import type {Metadata} from 'next';
import {getFormatter, getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {studentProgress} from '@/lib/analytics/progress';
import {RESULTS_PAGE_SIZE, kindShown, studentResults} from '@/lib/analytics/results';
import {logger} from '@/lib/logger';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {StudentProgressScreen} from '@/components/analytics/StudentProgressScreen';
import type {StudentProgressView} from '@/components/analytics/types';

/**
 * My progress (v2 §6): activity, score trend, chapter strength by marks at
 * risk, question types, weak concepts, an estimated board score, and every
 * submitted paper (Home's "All results" lands here). Every section that has
 * nothing yet says what to do to fill it.
 *
 *   ?page=2   the results list's page
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return {title: (await getTranslations('nav.student'))('progress')};
}

const TREND_POINTS = 20;

export default async function ProgressPage({
  searchParams,
}: {
  searchParams: Promise<{page?: string}>;
}) {
  const user = await requireUser('/s/progress');
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return (
      <ComingSoon
        title={(await getTranslations('nav.student'))('progress')}
        standardNumber={user.student?.standardNumber ?? 11}
      />
    );
  }

  const {page} = await searchParams;
  const started = performance.now();
  const [progress, results] = await Promise.all([
    studentProgress(context),
    studentResults(context.userId, page),
  ]);
  logger.debug('progress.computed', {ms: Math.round(performance.now() - started)});

  const t = await getTranslations('progress');
  const home = await getTranslations('home');
  const format = await getFormatter();

  const view: StudentProgressView = {
    activity: {
      grid: progress.activity.grid,
      activeDays: progress.activity.activeDays,
      weeks: progress.activity.weeks,
    },
    streak: progress.activity.streaks.current,
    longestStreak: progress.activity.streaks.longest,
    // The latest twenty, oldest first: more points than that stop being a
    // line a student can read on a phone.
    trend: progress.trend.slice(-TREND_POINTS).map((point) => ({
      key: point.attemptId,
      title: point.title,
      date: format.dateTime(point.at, {day: 'numeric', month: 'short'}),
      percent: Math.round(point.percent),
      partial: point.partial,
      classAverage: point.classAverage === null ? null : Math.round(point.classAverage),
    })),
    classAverageShown: progress.classAverageShown,
    chapters: progress.chapters,
    types: progress.types.map((type) => ({
      ...type,
      name: t(`typeName.${type.type}`),
    })),
    weak: progress.weak,
    estimate: progress.estimate,
    estimateWaiting: progress.estimateWaiting,
    results: {
      page: results.page,
      pages: Math.max(1, Math.ceil(results.total / RESULTS_PAGE_SIZE)),
      total: results.total,
      rows: results.rows.map((row) => ({
        id: row.id,
        at: format.dateTime(row.at, {
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit',
        }),
        title: row.title,
        kind: kindShown(row.kind),
        score: home('scoreFull', {score: row.score, total: row.totalMarks}),
        pending: row.pending,
      })),
    },
  };

  return <StudentProgressScreen view={view} />;
}
