import type {Metadata} from 'next';
import {IntegrityType} from '@prisma/client';
import {getFormatter, getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {flagPage, type FlagRow} from '@/lib/analytics/flags';
import {prisma} from '@/lib/prisma';
import {FlagsScreen, type FlagGroupView, type FlagsView} from '@/components/analytics/FlagsScreen';
import {reviewFlagAction, reviewFlagsAction} from './actions';

/**
 * Integrity flags (spec §12.3).
 *
 * Filters live in the URL so a teacher can keep "everything unreviewed from
 * Unit Test 3" as a link. The events are the same as ever; the screen shows
 * them one row per student per paper, which is the question a teacher asks
 * ("who, in which exam, how often"), with every event in that row's timeline
 * (D-128). Times are India Standard Time, as the exam hall's clock is.
 *
 * The status filter opens on "To review": the screen is for the flags still
 * waiting on a teacher, and `?reviewed=all` or `yes` shows the rest.
 * `?student=` narrows to one student (the control room links each row
 * there) and `?attempt=` to one student's one paper (the student profile's
 * test rows link there).
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('flags')};
}

const ZONE = 'Asia/Kolkata';

export default async function FlagsPage({
  searchParams,
}: {
  searchParams: Promise<{
    reviewed?: string;
    type?: string;
    exam?: string;
    student?: string;
    attempt?: string;
  }>;
}) {
  await requireAction('integrity.review');
  const format = await getFormatter();
  const query = await searchParams;

  const type =
    query.type && query.type in IntegrityType ? (query.type as IntegrityType) : undefined;

  // No `reviewed` in the URL is "to review"; `all` is everything.
  const reviewed: 'yes' | 'no' | 'all' =
    query.reviewed === 'yes' || query.reviewed === 'all' ? query.reviewed : 'no';

  const [page, student, attempt] = await Promise.all([
    flagPage({
      reviewed: reviewed === 'all' ? undefined : reviewed,
      type,
      liveExamId: query.exam || undefined,
      userId: query.student || undefined,
      attemptId: query.attempt || undefined,
    }),
    query.student
      ? prisma.studentProfile.findUnique({
          where: {userId: query.student},
          select: {fullName: true},
        })
      : null,
    query.attempt
      ? prisma.attempt.findUnique({
          where: {id: query.attempt},
          select: {paper: {select: {title: true}}},
        })
      : null,
  ]);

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
      reviewed,
      type: query.type ?? '',
      liveExamId: query.exam ?? '',
      studentId: query.student ?? '',
      studentName: student?.fullName ?? '',
      attemptId: query.attempt ?? '',
      attemptTitle: attempt?.paper.title ?? '',
    },
  };

  return <FlagsScreen view={view} review={reviewFlagAction} reviewAll={reviewFlagsAction} />;
}

/** Newest first, one group per attempt, events newest first inside it. */
function groupByAttempt(rows: readonly FlagRow[]): FlagRow[][] {
  const groups = new Map<string, FlagRow[]>();
  for (const row of rows) groups.set(row.attemptId, [...(groups.get(row.attemptId) ?? []), row]);
  return [...groups.values()];
}
