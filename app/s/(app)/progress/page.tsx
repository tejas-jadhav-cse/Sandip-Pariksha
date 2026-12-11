import {getFormatter} from 'next-intl/server';
import {PaperKind} from '@prisma/client';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {studentAnalytics} from '@/lib/analytics/student';
import {accuracyBand} from '@/lib/analytics/readiness';
import {prisma} from '@/lib/prisma';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {StudentProgressScreen} from '@/components/analytics/StudentProgressScreen';
import type {StudentProgressView} from '@/components/analytics/types';

/**
 * My progress (spec §12.2, §14.2, design/StudentProgress.dc.html).
 *
 * The same `studentAnalytics` the home page reads, shaped differently. One
 * source on purpose: a readiness of 68 on the home card and 71 here would
 * make a student trust neither.
 */

export const dynamic = 'force-dynamic';

export default async function ProgressPage() {
  const user = await requireUser('/s/progress');
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return <ComingSoon standardNumber={user.student?.standardNumber ?? 11} />;
  }

  const format = await getFormatter();
  const [analytics, year] = await Promise.all([
    studentAnalytics(context),
    prisma.studentProfile.findUnique({
      where: {userId: user.id},
      select: {academicYear: {select: {label: true}}},
    }),
  ]);

  const practiceKinds: PaperKind[] = [
    PaperKind.CHAPTER,
    PaperKind.CONCEPT,
    PaperKind.QUICK,
    PaperKind.PRACTICE,
  ];

  // The type a student is losing most marks on, out of those they have
  // actually met. A bar at 0% they have never attempted is not a weakness.
  const attempted = analytics.types.filter((type) => type.accuracy !== null);
  const weakest =
    attempted.length > 0
      ? attempted.reduce((worst, type) => (type.accuracy! < worst.accuracy! ? type : worst))
      : null;

  const view: StudentProgressView = {
    streamName: context.streamName,
    yearLabel: year?.academicYear.label ?? '',
    readiness: analytics.readiness.score,
    readinessDelta:
      analytics.readinessLastWeek === null
        ? null
        : analytics.readiness.score - analytics.readinessLastWeek,
    mockAverage:
      analytics.mockAverage === null
        ? null
        : format.number(analytics.mockAverage, {maximumFractionDigits: 0}),
    testsTaken: analytics.testsTaken,
    fullMocks: analytics.attempts.filter((attempt) => attempt.kind === PaperKind.FULL_MOCK).length,
    practiceTests: analytics.attempts.filter((attempt) => practiceKinds.includes(attempt.kind))
      .length,
    liveAttended: analytics.liveAttended,
    liveAllowed: analytics.liveAllowed,
    integrityFlags: analytics.integrityFlags,
    mocks: analytics.fullMocks.map((mock) => ({
      key: mock.id,
      label: format.dateTime(mock.at, {day: 'numeric', month: 'short'}),
      value: Math.round(mock.score),
    })),
    totalMarks: context.blueprint.totalMarks || 80,
    types: analytics.types.map((type) => ({
      label: type.label,
      accuracy: type.accuracy,
      band: accuracyBand(type.accuracy),
    })),
    weakestType: weakest?.label ?? null,
    chapters: analytics.chapters.map((chapter) => ({
      code: chapter.code,
      name: `${chapter.number} ${chapter.name}`,
      boardMarks: chapter.boardMarks,
      progress: chapter.progress,
      accuracy: chapter.accuracy,
      priority: chapter.priority,
    })),
    mistakes: analytics.mistakes,
    recentMistakes: analytics.recentMistakes.map((mistake) => ({
      questionId: mistake.questionId,
      label: mistake.label,
      where: `${mistake.chapterName} · ${mistake.paperTitle}`,
      // A question body can carry markdown image refs and code spans; the
      // card wants a sentence, so it is trimmed rather than rendered.
      body: mistake.body
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .trim()
        .slice(0, 160),
    })),
  };

  return <StudentProgressScreen view={view} />;
}
