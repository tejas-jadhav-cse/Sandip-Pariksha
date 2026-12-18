import {getFormatter, getTranslations} from 'next-intl/server';
import {AttemptStatus, PaperKind} from '@prisma/client';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {fixedPapers, seriesForStudent} from '@/lib/attempts/tests-catalogue';
import {prisma} from '@/lib/prisma';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {TestsScreen} from '@/components/tests/TestsScreen';
import {TESTS_TABS, type TestsTab} from '@/components/tests/tabs';

/**
 * Tests (v2 §3): Mock test · Papers · Test series. Everything here opens in
 * the board-style exam screen; untimed practice is its own menu item.
 */

export const dynamic = 'force-dynamic';

export default async function TestsPage({searchParams}: {searchParams: Promise<{tab?: string}>}) {
  const user = await requireUser('/s/tests');
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return (
      <ComingSoon
        title={(await getTranslations('nav.student'))('tests')}
        standardNumber={user.student?.standardNumber ?? 11}
      />
    );
  }

  const t = await getTranslations('tests');
  const format = await getFormatter();
  const {tab} = await searchParams;

  const [papers, series, bestMock] = await Promise.all([
    fixedPapers(context),
    seriesForStudent(context),
    prisma.attempt.findFirst({
      where: {
        userId: user.id,
        status: AttemptStatus.SUBMITTED,
        paper: {kind: PaperKind.FULL_MOCK, forUserId: user.id},
      },
      orderBy: {scoreTotal: 'desc'},
      select: {scoreTotal: true},
    }),
  ]);

  const duration = (minutes: number | null): string =>
    minutes === null
      ? t('untimed')
      : minutes >= 60
        ? t('durationHours', {
            hours: Math.floor(minutes / 60),
            minutes: String(minutes % 60).padStart(2, '0'),
          })
        : t('durationMinutes', {minutes});
  const meta = (marks: number, minutes: number | null) =>
    t('meta', {marks, duration: duration(minutes)});
  const score = (value: number | null, total: number, pending: boolean) =>
    value === null
      ? null
      : pending
        ? t('lastScorePending', {score: value, total})
        : t('lastScore', {score: value, total});
  const day = (value: Date) => format.dateTime(value, {day: 'numeric', month: 'short'});

  const initialTab: TestsTab = TESTS_TABS.find((value) => value === tab) ?? 'mock';

  return (
    <TestsScreen
      initialTab={initialTab}
      mock={{
        title: t('mockTitle', {stream: context.streamName}),
        meta: meta(context.blueprint.totalMarks, context.blueprint.durationMin),
        best:
          bestMock?.scoreTotal !== null && bestMock?.scoreTotal !== undefined
            ? t('bestScore', {score: bestMock.scoreTotal, total: context.blueprint.totalMarks})
            : t('notAttempted'),
      }}
      papers={papers.map((paper) => ({
        id: paper.id,
        kind: paper.kind,
        title: paper.title,
        pyqYear: paper.pyqYear,
        meta: meta(paper.totalMarks, paper.durationMin),
        last: score(paper.lastScore, paper.totalMarks, paper.lastPending),
        resume: paper.inProgressId !== null,
        hasPdf: paper.hasPdf,
      }))}
      series={series.map((entry) => ({
        id: entry.id,
        name: entry.name,
        items: entry.items.map((item) => ({
          paperId: item.paperId,
          title: t('seriesPaper', {n: item.position, title: item.title}),
          meta: meta(item.totalMarks, item.durationMin),
          window: t('seriesWindow', {from: day(item.opensAt), to: day(item.closesAt)}),
          state: item.state,
          last: score(item.lastScore, item.totalMarks, item.lastPending),
          resume: item.inProgressId !== null,
        })),
      }))}
    />
  );
}
