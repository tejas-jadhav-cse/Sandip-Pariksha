import type {Metadata} from 'next';
import {getFormatter, getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {seriesCard, studentHome} from '@/lib/analytics/home';
import {isPracticeKind, kindShown, toResult} from '@/lib/analytics/results';
import {studentActivity} from '@/lib/analytics/activity';
import {partOfDay} from '@/lib/analytics/greeting';
import {daysUntilExam} from '@/lib/analytics/countdown';
import {openTimedAttempts} from '@/lib/attempts/open';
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

export async function generateMetadata(): Promise<Metadata> {
  return {title: (await getTranslations('nav.student'))('home')};
}

/** The activity map on Home: a full year, like GitHub, so it fills its card (D-138). */
const HOME_WEEKS = 52;

/** Home lists the last few; the rest are on My progress. */
const HOME_RESULTS = 5;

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

  const [home, series, activity, open, tTests] = await Promise.all([
    studentHome(context),
    seriesCard(context),
    studentActivity(context.userId, HOME_WEEKS),
    openTimedAttempts(context.userId),
    getTranslations('tests'),
  ]);
  // The one paper to offer back on Home: a running clock first, then the
  // most recently opened (openTimedAttempts lists them newest first).
  const openOne = open.find((entry) => entry.secondsLeft !== null) ?? open[0] ?? null;
  const openPaper = openOne
    ? {
        attemptId: openOne.attemptId,
        title: openOne.title,
        status:
          openOne.secondsLeft === null
            ? tTests('notStartedYet')
            : openOne.secondsLeft >= 3600
              ? tTests('timeLeftHours', {
                  hours: Math.floor(openOne.secondsLeft / 3600),
                  minutes: Math.floor((openOne.secondsLeft % 3600) / 60),
                })
              : tTests('timeLeftMinutes', {
                  minutes: Math.max(1, Math.floor(openOne.secondsLeft / 60)),
                }),
      }
    : null;
  const student = user.student!;
  const {analytics} = home;

  const time = (value: Date) => format.dateTime(value, {hour: '2-digit', minute: '2-digit'});
  const day = (value: Date) => format.dateTime(value, {day: 'numeric', month: 'short'});
  const dayAndTime = (value: Date) =>
    format.dateTime(value, {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'});

  const view: StudentHomeView = {
    userId: user.id,
    openPaper,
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
          state: home.liveExam.state,
          canEnter: home.liveExam.canEnter,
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
    results: analytics.attempts
      .filter((attempt) => !isPracticeKind(attempt.kind))
      .slice(0, HOME_RESULTS)
      .map((attempt) => {
        const result = toResult({
          id: attempt.id,
          at: attempt.at,
          title: attempt.paperTitle,
          kind: attempt.kind,
          scoreAuto: attempt.scoreAuto,
          scoreTotal: attempt.scoreTotal,
          totalMarks: attempt.totalMarks,
          manualPending: attempt.manualPending,
        });
        return {
          id: result.id,
          at: dayAndTime(result.at),
          title: result.title,
          kind: kindShown(result.kind),
          score: t('scoreFull', {score: result.score, total: result.totalMarks}),
          pending: result.pending,
        };
      }),
  };

  return <StudentHomeScreen view={view} />;
}
