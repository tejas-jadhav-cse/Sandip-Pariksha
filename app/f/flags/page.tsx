import {IntegrityType} from '@prisma/client';
import {getFormatter} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {flagPage, type FlagRow} from '@/lib/analytics/flags';
import {FlagsScreen, type FlagGroupView, type FlagsView} from '@/components/analytics/FlagsScreen';
import {reviewFlagAction} from './actions';

/**
 * Integrity flags (spec §12.3).
 *
 * Filters live in the URL so a teacher can keep "everything unreviewed from
 * Unit Test 3" as a link. The events are the same as ever; the screen shows
 * them one row per student per paper, which is the question a teacher asks
 * ("who, in which exam, how often"), with every event in that row's timeline
 * (D-128). Times are India Standard Time, as the exam hall's clock is.
 */

export const dynamic = 'force-dynamic';

const ZONE = 'Asia/Kolkata';

export default async function FlagsPage({
  searchParams,
}: {
  searchParams: Promise<{reviewed?: string; type?: string; exam?: string}>;
}) {
  await requireAction('integrity.review');
  const format = await getFormatter();
  const query = await searchParams;

  const type =
    query.type && query.type in IntegrityType ? (query.type as IntegrityType) : undefined;

  const page = await flagPage({
    reviewed: query.reviewed === 'yes' || query.reviewed === 'no' ? query.reviewed : undefined,
    type,
    liveExamId: query.exam || undefined,
  });

  const stamp = (at: Date) =>
    format.dateTime(at, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: ZONE,
    });
  const clock = (at: Date) =>
    format.dateTime(at, {hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: ZONE});

  const view: FlagsView = {
    groups: groupByAttempt(page.rows).map((events): FlagGroupView => {
      const first = events[events.length - 1]!;
      const last = events[0]!;
      const counts = new Map<string, number>();
      for (const event of events) counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
      return {
        key: first.attemptId,
        studentName: first.student?.fullName ?? '—',
        studentPrn: first.student?.prn ?? '',
        userId: first.student?.userId ?? null,
        exam: first.liveExamTitle ?? first.paperTitle,
        total: events.length,
        warnings: events.filter((event) => event.countsAsWarning).length,
        unreviewed: events.filter((event) => !event.reviewed).length,
        counts: [...counts].map(([typeKey, count]) => ({typeKey, count})),
        first: stamp(first.at),
        last: stamp(last.at),
        events: events.map((event) => ({
          id: event.id,
          day: format.dateTime(event.at, {day: 'numeric', month: 'short', timeZone: ZONE}),
          time: clock(event.at),
          typeKey: event.type,
          duration: event.durationMs ? `${Math.round(event.durationMs / 1000)}s` : null,
          countsAsWarning: event.countsAsWarning,
          reviewed: event.reviewed,
          note: event.note,
        })),
      };
    }),
    total: page.total,
    shown: page.rows.length,
    unreviewed: page.unreviewed,
    liveExams: page.liveExams,
    types: Object.values(IntegrityType),
    filters: {
      reviewed: query.reviewed ?? '',
      type: query.type ?? '',
      liveExamId: query.exam ?? '',
    },
  };

  return <FlagsScreen view={view} review={reviewFlagAction} />;
}

/** Newest first, one group per attempt, events newest first inside it. */
function groupByAttempt(rows: readonly FlagRow[]): FlagRow[][] {
  const groups = new Map<string, FlagRow[]>();
  for (const row of rows) groups.set(row.attemptId, [...(groups.get(row.attemptId) ?? []), row]);
  return [...groups.values()];
}
