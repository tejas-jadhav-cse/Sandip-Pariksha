import {getFormatter, getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {KIND_LABEL, seriesCard, studentHome} from '@/lib/analytics/home';
import {studentActivity} from '@/lib/analytics/activity';
import {partOfDay} from '@/lib/analytics/greeting';
import {daysUntilExam} from '@/lib/analytics/countdown';
import {accuracyBand} from '@/lib/analytics/readiness';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {StudentHomeScreen} from '@/components/analytics/StudentHomeScreen';
import type {StudentHomeView} from '@/components/analytics/types';

/**
 * The student's home (spec §12.2, design/StudentHome.dc.html).
 *
 * Std 11 sees "Coming soon" here as everywhere else: with no active syllabus
 * there is no readiness to report and no chapter to continue, and a home page
 * of zeroes would read as a broken account rather than a subject that has not
 * started (spec §2.5).
 */

export const dynamic = 'force-dynamic';

/** The activity map on Home: a full year, like GitHub, so it fills its card (D-138). */
const HOME_WEEKS = 52;

export default async function StudentHomePage() {
  const user = await requireUser('/s');
  const context = await studentContext(user);

  if (!context || !context.standardIsLive) {
    return (
      <ComingSoon
        title={(await getTranslations('nav.student'))('home')}
        standardNumber={user.student?.standardNumber ?? 11}
      />
    );
  }

  const t = await getTranslations('home');
  const format = await getFormatter();

  const [home, series, activity] = await Promise.all([
    studentHome(context),
    seriesCard(context),
    studentActivity(context.userId, HOME_WEEKS),
  ]);
  const student = user.student!;
  const {analytics} = home;

  const time = (value: Date) => format.dateTime(value, {hour: '2-digit', minute: '2-digit'});
  const day = (value: Date) => format.dateTime(value, {day: 'numeric', month: 'short'});

  const view: StudentHomeView = {
    userId: user.id,
    name: student.fullName.split(' ')[0] ?? '',
    partOfDay: partOfDay(),
    classLine: t('classLine', {
      standard: student.standardNumber,
      stream: t.has(`stream.${student.streamCode}`)
        ? t(`stream.${student.streamCode}`)
        : student.streamName,
      division: student.division,
    }),
    streak: activity.streaks.current,
    activity: {grid: activity.grid, activeDays: activity.activeDays, weeks: activity.weeks},
    examDaysLeft: daysUntilExam(home.examDate),
    readiness: analytics.readiness.score,
    readinessDelta:
      analytics.readinessLastWeek === null
        ? null
        : analytics.readiness.score - analytics.readinessLastWeek,
    mockAverage:
      analytics.mockAverage === null
        ? null
        : format.number(analytics.mockAverage, {
            maximumFractionDigits: 0,
          }),
    testsTaken: analytics.testsTaken,
    fullMockCount: analytics.attempts.filter((attempt) => attempt.kind === 'FULL_MOCK').length,
    liveExam: home.liveExam
      ? {
          code: home.liveExam.code,
          title: home.liveExam.title,
          scheduledAt: time(home.liveExam.scheduledAt),
          totalMarks: home.liveExam.totalMarks,
          durationMin: home.liveExam.durationMin,
          open: home.liveExam.open,
        }
      : null,
    series: series
      ? {
          name: series.name,
          done: series.done,
          total: series.total,
          closesAt: series.closesAt ? day(series.closesAt) : null,
          average:
            series.averageScore === null
              ? null
              : format.number(series.averageScore, {maximumFractionDigits: 0}),
          nextPaperId: series.nextPaperId,
          nextPosition: series.nextPosition,
        }
      : null,
    weak: analytics.weak.map((concept) => ({
      code: concept.code,
      name: concept.name,
      accuracy: concept.accuracy,
      band: accuracyBand(concept.accuracy),
    })),
    chapters: analytics.chapters.map((chapter) => ({
      code: chapter.code,
      number: chapter.number,
      title: chapter.name,
      name: `${chapter.number} ${chapter.name}`,
      boardMarks: chapter.boardMarks,
      progress: chapter.progress,
      accuracy: chapter.accuracy,
      priority: chapter.priority,
    })),
    // Five, as the design shows — the rest are on /s/progress.
    results: analytics.attempts.slice(0, 5).map((attempt) => ({
      id: attempt.id,
      at: day(attempt.at),
      title: attempt.paperTitle,
      kindKey: KIND_LABEL[attempt.kind],
      score: attempt.manualPending
        ? t('scorePartial', {score: attempt.scoreAuto ?? 0, total: attempt.totalMarks})
        : t('scoreFull', {score: attempt.scoreTotal ?? 0, total: attempt.totalMarks}),
      pending: attempt.manualPending,
    })),
  };

  return <StudentHomeScreen view={view} />;
}
