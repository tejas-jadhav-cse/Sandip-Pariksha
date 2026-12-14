import {prisma} from '../prisma';
import {
  ACTIVITY_ZONE,
  type ActivityGrid,
  type DayCounts,
  type Streaks,
  addDays,
  buildGrid,
  dayTotal,
  kolkataDay,
  streaks,
} from './activity-grid';

/**
 * A student's activity map (v2 §1.4), read from records that already exist.
 *
 * No heartbeat, no time tracking, no table of its own: a day counts what the
 * student finished on it — practice sessions, submitted mocks and papers,
 * submitted live exams. One grouped query per source (attempts, practice
 * sessions), each over an index that starts with the student.
 */

export interface StudentActivity {
  grid: ActivityGrid;
  streaks: Streaks;
  /** Days with at least one activity inside the grid. */
  activeDays: number;
  weeks: number;
}

/** Paper kinds by the bucket the tooltip names them in. */
type Bucket = keyof DayCounts;

const BUCKET_BY_KIND: Record<string, Bucket> = {
  FULL_MOCK: 'mock',
  CUSTOM: 'mock',
  MODEL: 'paper',
  PYQ: 'paper',
  SERIES: 'paper',
  LIVE: 'live',
};

export async function studentActivity(
  userId: string,
  weeks: number,
  now: Date = new Date(),
): Promise<StudentActivity> {
  const today = kolkataDay(now);
  // A day early, so a Kolkata day that started before UTC midnight is whole.
  const since = new Date(`${addDays(today, -7 * weeks - 1)}T00:00:00Z`);

  const counts = await activityCounts(userId, since);

  const grid = buildGrid(today, weeks, counts);
  const active = new Set<string>();
  for (const [day, value] of counts) {
    if (day >= grid.firstDay && day <= today && dayTotal(value) > 0) active.add(day);
  }

  return {grid, streaks: streaks(active, today), activeDays: active.size, weeks};
}

/** Day → counts, for one student since `since`. */
export async function activityCounts(
  userId: string,
  since: Date,
): Promise<Map<string, DayCounts>> {
  // Timestamps are stored as UTC wall time without a zone, so they are
  // pinned to UTC first and then read in Kolkata.
  const attempts = await prisma.$queryRaw<{day: string; kind: string; n: number}[]>`
    SELECT to_char((a."submittedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${ACTIVITY_ZONE}, 'YYYY-MM-DD') AS day,
           p.kind::text AS kind,
           count(*)::int AS n
    FROM "Attempt" a
    JOIN "Paper" p ON p.id = a."paperId"
    WHERE a."userId" = ${userId}
      AND a.status = 'SUBMITTED'
      AND a."isPreview" = false
      AND a."submittedAt" >= ${since}
    GROUP BY 1, 2`;

  const counts = new Map<string, DayCounts>();
  const add = (day: string, bucket: Bucket, n: number) => {
    const entry = counts.get(day) ?? {practice: 0, mock: 0, paper: 0, live: 0};
    entry[bucket] += n;
    counts.set(day, entry);
  };

  for (const row of attempts) {
    const bucket = BUCKET_BY_KIND[row.kind];
    if (bucket) add(row.day, bucket, Number(row.n));
  }

  const sessions = await prisma.$queryRaw<{day: string; n: number}[]>`
    SELECT to_char((s."endedAt" AT TIME ZONE 'UTC') AT TIME ZONE ${ACTIVITY_ZONE}, 'YYYY-MM-DD') AS day,
           count(*)::int AS n
    FROM "PracticeSession" s
    WHERE s."userId" = ${userId}
      AND s."endedAt" >= ${since}
    GROUP BY 1`;
  for (const row of sessions) add(row.day, 'practice', Number(row.n));

  return counts;
}
