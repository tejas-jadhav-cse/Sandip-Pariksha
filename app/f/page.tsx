import type {Metadata} from 'next';
import {getFormatter, getTranslations} from 'next-intl/server';
import {prisma} from '@/lib/prisma';
import {requireAction} from '@/lib/auth/current-user';
import {facultyDashboard, THIN_BANK} from '@/lib/analytics/faculty';
import {reportRows} from '@/lib/live/reports';
import {partOfDay} from '@/lib/analytics/greeting';
import {
  FacultyDashboardScreen,
  type FacultyDashboardView,
} from '@/components/analytics/FacultyDashboardScreen';

/**
 * The faculty dashboard (spec §12.3, design/FacultyDashboard.dc.html).
 *
 * Everything here is a count over the whole college: a faculty member manages
 * every student by default (spec §1), and the batch-scope field on their
 * profile is off at launch.
 */

export const dynamic = 'force-dynamic';

const ZONE = 'Asia/Kolkata';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('dashboard')};
}

export default async function FacultyDashboardPage() {
  // The layout checks the area; the page checks the action (OWASP review, A01).
  const user = await requireAction('analytics.viewAll');
  const t = await getTranslations('faculty');
  const format = await getFormatter();

  const [data, reports, year] = await Promise.all([
    facultyDashboard(),
    reportRows(5),
    prisma.academicYear.findFirst({where: {status: 'OPEN'}, select: {label: true}}),
  ]);

  const live = data.liveCard;
  // Today's exam needs only its time; any other day needs its date too.
  const at = live
    ? live.kind === 'now' || live.kind === 'today'
      ? format.dateTime(live.scheduledAt, {hour: '2-digit', minute: '2-digit', timeZone: ZONE})
      : format.dateTime(live.scheduledAt, {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          timeZone: ZONE,
        })
    : '';
  const day = live
    ? format.dateTime(live.scheduledAt, {day: 'numeric', month: 'short', timeZone: ZONE})
    : '';

  const view: FacultyDashboardView = {
    // The same Kolkata time of day the student Home greets with.
    greeting: t(`greetingAt.${partOfDay()}`, {name: user.faculty?.name ?? user.loginId}),
    today: format.dateTime(new Date(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: ZONE,
    }),
    yearLabel: year?.label ?? '',
    students: data.students,
    streamSplit:
      data.byStream.length > 0
        ? data.byStream.map((stream) => `${stream.name} ${stream.count}`).join(' · ')
        : t('kpi.noStudents'),
    activeThisWeek: data.activeThisWeek,
    activePercent: data.students > 0 ? Math.round((data.activeThisWeek / data.students) * 100) : 0,
    pendingChecks: data.pendingChecks,
    pendingPapers: data.pendingPapers,
    coveragePercent: data.coveragePercent,
    liveCard: live
      ? {
          kind: live.kind,
          id: live.id,
          title: live.title,
          stateKey: live.state,
          meta: t('liveMeta', {
            batches: live.batchNames.join(', ') || '—',
            marks: live.totalMarks,
            minutes: live.durationMin ?? 0,
            at,
          }),
          note:
            live.kind === 'staleLobby'
              ? t('liveCard.staleLobbyNote', {date: day})
              : live.kind === 'staleScheduled'
                ? t('liveCard.staleScheduledNote', {date: day})
                : null,
          present: live.present,
          allowed: live.allowed,
        }
      : null,
    alerts: data.alerts.map((alert) => ({
      key: alert.key,
      tone: alert.tone,
      text: t(`alert.${alert.messageKey}`, alert.values),
      href: alert.href,
    })),
    queue: data.queue.map((paper) => ({
      paperId: paper.paperId,
      title: paper.title,
      stream: paper.streamName,
      // Two "Mock test · Science" rows are told apart by who and when.
      meta: paper.lastSubmittedAt
        ? t('queueMeta', {
            students: paper.students,
            date: format.dateTime(paper.lastSubmittedAt, {
              day: 'numeric',
              month: 'short',
              timeZone: ZONE,
            }),
          })
        : t('queueMetaNoDate', {students: paper.students}),
      pending: paper.pending,
      href: paper.href,
    })),
    coverage: data.coverage.map((chapter) => ({
      code: `${chapter.streamCode}-${chapter.code}`,
      name: `${chapter.streamName} · ${chapter.name}`,
      hasRoadmap: chapter.hasRoadmap,
      questions: chapter.approvedQuestions,
      thin: chapter.approvedQuestions < THIN_BANK,
    })),
    thinTarget: THIN_BANK,
    reports,
  };

  return <FacultyDashboardScreen view={view} />;
}
