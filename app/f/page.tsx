import {getFormatter, getTranslations} from 'next-intl/server';
import {prisma} from '@/lib/prisma';
import {requireAction} from '@/lib/auth/current-user';
import {facultyDashboard} from '@/lib/analytics/faculty';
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

export default async function FacultyDashboardPage() {
  // The layout checks the area; the page checks the action (OWASP review, A01).
  const user = await requireAction('analytics.viewAll');
  const t = await getTranslations('faculty');
  const format = await getFormatter();

  const [data, year] = await Promise.all([
    facultyDashboard(),
    prisma.academicYear.findFirst({where: {status: 'OPEN'}, select: {label: true}}),
  ]);

  const view: FacultyDashboardView = {
    name: user.faculty?.name ?? user.loginId,
    today: format.dateTime(new Date(), {weekday: 'long', day: 'numeric', month: 'long'}),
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
    liveToday: data.liveToday
      ? {
          id: data.liveToday.id,
          title: data.liveToday.title,
          stateKey: data.liveToday.state,
          meta: t('liveMeta', {
            batches: data.liveToday.batchNames.join(', ') || '—',
            marks: data.liveToday.totalMarks,
            minutes: data.liveToday.durationMin ?? 0,
            at: format.dateTime(data.liveToday.scheduledAt, {
              hour: '2-digit',
              minute: '2-digit',
            }),
          }),
          present: data.liveToday.present,
          allowed: data.liveToday.allowed,
        }
      : null,
    alerts: data.alerts.map((alert) => ({
      key: alert.key,
      tone: alert.tone,
      text: t(`alert.${alert.messageKey}`, alert.values),
      href: alert.href,
    })),
    queue: data.queue,
    coverage: data.coverage.map((chapter) => ({
      code: `${chapter.streamCode}-${chapter.code}`,
      name: `${chapter.streamName} · ${chapter.name}`,
      slots: chapter.slots,
      questions: chapter.approvedQuestions,
      thin: chapter.approvedQuestions < 60,
    })),
  };

  return <FacultyDashboardScreen view={view} />;
}
