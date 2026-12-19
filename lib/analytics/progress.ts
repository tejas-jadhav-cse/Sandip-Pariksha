import {Prisma, QType} from '@prisma/client';
import type {StudentContext} from '../attempts/context';
import {prisma} from '../prisma';
import {type StudentActivity, studentActivity} from './activity';
import {type StudentAnalytics, studentAnalytics} from './student';

/**
 * My progress, rebuilt (v2 §6): six sections, each computed from practice
 * session summaries, the concept/type roll-ups they and the papers write, and
 * submitted attempts — in a handful of grouped queries.
 */

/** Timed papers that make the score trend: mocks, papers and test series. */
const TREND_KINDS = ['FULL_MOCK', 'CUSTOM', 'MODEL', 'PYQ', 'SERIES'] as const;
/** "Full papers" for the board estimate: the whole 80-mark pattern. */
const FULL_KINDS = new Set(['FULL_MOCK', 'MODEL', 'PYQ', 'SERIES']);

/** The class average needs this many classmates before it is shown. */
export const MIN_CLASSMATES = 5;
/** A classmate's paper counts towards a point's average within this window. */
const AVERAGE_WINDOW_DAYS = 7;

export interface TrendPoint {
  attemptId: string;
  title: string;
  kind: string;
  at: Date;
  /** 0–100. */
  percent: number;
  /** True when Q7/Q8 are not checked yet and the point is Q1–Q6 only. */
  partial: boolean;
  /** 0–100, or null when there are too few classmates to show one. */
  classAverage: number | null;
}

export interface ChapterRisk {
  code: string;
  name: string;
  /** 0–1, or null when nothing in the chapter has been tried. */
  accuracy: number | null;
  boardMarks: number;
  /** marks × (1 − accuracy); a chapter not tried has every mark at risk. */
  atRisk: number;
}

export interface TypeBar {
  type: QType;
  label: string;
  accuracy: number | null;
  attempts: number;
}

export interface WeakConceptRow {
  code: string;
  name: string;
  chapterName: string;
  accuracy: number;
  attempts: number;
}

export interface StudentProgress {
  activity: StudentActivity;
  trend: TrendPoint[];
  classAverageShown: boolean;
  chapters: ChapterRisk[];
  types: TypeBar[];
  weak: WeakConceptRow[];
  /** Out of the blueprint's total, from the last three fully checked full papers. */
  estimate: {low: number; high: number; total: number; waiting: number} | null;
  /** Full papers still waiting for Q7/Q8, newer than any the estimate used. */
  estimateWaiting: number;
}

const OBJECTIVE: readonly QType[] = [
  QType.FIB,
  QType.TF,
  QType.MCQ1,
  QType.MCQ2,
  QType.MCQ3,
  QType.MATCH,
];

interface ScoredRow {
  id: string;
  userId: string;
  title: string;
  kind: string;
  submittedAt: Date;
  scoreAuto: number | null;
  scoreTotal: number | null;
  totalMarks: number;
  manualPending: boolean;
  autoMarks: number;
}

/**
 * Submitted timed papers with what Q1–Q6 were worth on each, for a set of
 * students. One query: the auto-checked marks of a paper are summed in a
 * lateral join rather than by a second round trip per paper.
 */
async function scoredAttempts(userIds: string[]): Promise<ScoredRow[]> {
  if (userIds.length === 0) return [];
  const rows = await prisma.$queryRaw<ScoredRow[]>`
    SELECT a.id, a."userId", p.title, p.kind::text AS kind, a."submittedAt",
           a."scoreAuto", a."scoreTotal", p."totalMarks", a."manualPending",
           coalesce(m.marks, 0)::float AS "autoMarks"
    FROM "Attempt" a
    JOIN "Paper" p ON p.id = a."paperId"
    LEFT JOIN LATERAL (
      SELECT sum(q.marks) AS marks
      FROM "Question" q
      WHERE q.type NOT IN ('SHORT', 'CODE')
        AND q.id IN (
          -- A shared paper's rows, or a generated paper's list (D-117).
          SELECT i."questionId" FROM "PaperItem" i WHERE i."paperId" = p.id
          UNION ALL
          SELECT e->>'q' FROM jsonb_array_elements(coalesce(p."itemList", '[]'::jsonb)) e
        )
    ) m ON true
    WHERE a."userId" IN (${Prisma.join(userIds)})
      AND a.status = 'SUBMITTED'
      AND a."isPreview" = false
      AND a."submittedAt" IS NOT NULL
      AND p.kind::text IN (${Prisma.join([...TREND_KINDS])})
    ORDER BY a."submittedAt" ASC`;
  return rows.map((row) => ({
    ...row,
    totalMarks: Number(row.totalMarks),
    autoMarks: Number(row.autoMarks),
  }));
}

/**
 * A paper's score as a percentage. Checked papers use the total; a paper
 * whose Q7/Q8 wait for a teacher uses Q1–Q6 out of what Q1–Q6 were worth,
 * and says so, rather than counting the unchecked marks as zero.
 */
export function percentOf(
  row: Pick<ScoredRow, 'scoreAuto' | 'scoreTotal' | 'totalMarks' | 'manualPending' | 'autoMarks'>,
): {
  percent: number;
  partial: boolean;
} | null {
  if (!row.manualPending && row.scoreTotal !== null && row.totalMarks > 0) {
    return {percent: (row.scoreTotal / row.totalMarks) * 100, partial: false};
  }
  if (row.autoMarks > 0) {
    return {percent: ((row.scoreAuto ?? 0) / row.autoMarks) * 100, partial: true};
  }
  return null;
}

/**
 * The estimated board score, from the last three full 80-mark papers that are
 * fully checked — the same basis as Home's "Average mock test" and the
 * readiness score, so the two pages cannot tell one student two stories.
 *
 * A paper whose Q7/Q8 wait for a teacher is left out rather than scaled up
 * from Q1–Q6 or counted with its unchecked marks as zero (which once showed
 * "0 / 80" here beside "13 / 80" on Home). `waiting` counts the full papers
 * newer than the newest one used that are still waiting, so the page can say
 * the estimate is behind and why.
 *
 * `rows` oldest first.
 */
export function fullPaperEstimate(
  rows: readonly Pick<ScoredRow, 'kind' | 'totalMarks' | 'scoreTotal' | 'manualPending'>[],
  total: number,
): {estimate: {low: number; high: number; total: number; waiting: number} | null; waiting: number} {
  const full = rows.filter((row) => FULL_KINDS.has(row.kind) && row.totalMarks === total);
  const isChecked = (row: (typeof full)[number]) => !row.manualPending && row.scoreTotal !== null;

  const lastChecked = full.reduce((at, row, index) => (isChecked(row) ? index : at), -1);
  const waiting = full.slice(lastChecked + 1).filter((row) => !isChecked(row)).length;

  const percents = full
    .filter(isChecked)
    .map((row) => ((row.scoreTotal ?? 0) / row.totalMarks) * 100);
  const range = boardEstimate(percents, total);
  return {estimate: range ? {...range, waiting} : null, waiting};
}

/** min–max of the last three full papers, scaled to the board total. */
export function boardEstimate(
  percents: readonly number[],
  total: number,
): {low: number; high: number; total: number} | null {
  const last = percents.slice(-3);
  if (last.length < 3) return null;
  const scaled = last.map((percent) => (percent / 100) * total);
  return {low: Math.round(Math.min(...scaled)), high: Math.round(Math.max(...scaled)), total};
}

/** Chapters with the most board marks at risk first. */
export function rankChapterRisk(
  chapters: readonly {code: string; name: string; accuracy: number | null; boardMarks: number}[],
): ChapterRisk[] {
  return chapters
    .map((chapter) => ({
      ...chapter,
      atRisk: chapter.boardMarks * (1 - (chapter.accuracy ?? 0)),
    }))
    .sort((a, b) => b.atRisk - a.atRisk || b.boardMarks - a.boardMarks);
}

export async function studentProgress(
  context: StudentContext,
  analytics?: StudentAnalytics,
): Promise<StudentProgress> {
  const batches = await prisma.batchStudent.findMany({
    where: {studentId: context.userId},
    select: {batchId: true},
  });
  const classmates = batches.length
    ? (
        await prisma.batchStudent.findMany({
          where: {
            batchId: {in: batches.map((row) => row.batchId)},
            studentId: {not: context.userId},
          },
          select: {studentId: true},
          distinct: ['studentId'],
        })
      ).map((row) => row.studentId)
    : [];

  const [activity, base, mine, theirs] = await Promise.all([
    studentActivity(context.userId, 52),
    analytics ? Promise.resolve(analytics) : studentAnalytics(context),
    scoredAttempts([context.userId]),
    scoredAttempts(classmates),
  ]);

  // --- Score trend, with the anonymous class average ----------------------
  const theirScores = theirs.flatMap((row) => {
    const scored = percentOf(row);
    return scored ? [{userId: row.userId, at: row.submittedAt, percent: scored.percent}] : [];
  });
  const contributors = new Set(theirScores.map((row) => row.userId));
  const classAverageShown = contributors.size >= MIN_CLASSMATES;
  const windowMs = AVERAGE_WINDOW_DAYS * 24 * 3600 * 1000;

  const trend: TrendPoint[] = mine.flatMap((row) => {
    const scored = percentOf(row);
    if (!scored) return [];
    let classAverage: number | null = null;
    if (classAverageShown) {
      const near = theirScores.filter(
        (other) => Math.abs(other.at.getTime() - row.submittedAt.getTime()) <= windowMs,
      );
      // Anonymous and never one person's score: a window with fewer than
      // the minimum classmates in it shows no average for that point.
      if (new Set(near.map((other) => other.userId)).size >= MIN_CLASSMATES) {
        classAverage = near.reduce((total, other) => total + other.percent, 0) / near.length;
      }
    }
    return [
      {
        attemptId: row.id,
        title: row.title,
        kind: row.kind,
        at: row.submittedAt,
        percent: scored.percent,
        partial: scored.partial,
        classAverage,
      },
    ];
  });

  // --- Chapters, types, weak concepts --------------------------------------
  const chapters = rankChapterRisk(
    base.chapters.map((chapter) => ({
      code: chapter.code,
      name: `${chapter.number} ${chapter.name}`,
      accuracy: chapter.accuracy,
      boardMarks: chapter.boardMarks,
    })),
  );

  const types: TypeBar[] = base.types
    .filter((type) => OBJECTIVE.includes(type.type))
    .map((type) => ({
      type: type.type,
      label: type.label,
      accuracy: type.accuracy,
      attempts: type.attempts,
    }));

  const weak: WeakConceptRow[] = base.chapters
    .flatMap((chapter) =>
      chapter.concepts
        .filter((concept) => concept.attempts >= 5 && concept.accuracy !== null)
        .map((concept) => ({
          code: concept.code,
          name: concept.name,
          chapterName: `${chapter.number} ${chapter.name}`,
          accuracy: concept.accuracy!,
          attempts: concept.attempts,
        })),
    )
    .sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts)
    .slice(0, 10);

  // --- Board estimate --------------------------------------------------------
  const {estimate, waiting} = fullPaperEstimate(mine, context.blueprint.totalMarks || 80);

  return {
    activity,
    trend,
    classAverageShown,
    chapters,
    types,
    weak,
    estimate,
    estimateWaiting: waiting,
  };
}
