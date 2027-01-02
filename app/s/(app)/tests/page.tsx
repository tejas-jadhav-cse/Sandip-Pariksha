import type {Metadata} from 'next';
import {getFormatter, getTranslations} from 'next-intl/server';
import {PaperKind} from '@prisma/client';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {openTimedAttempts} from '@/lib/attempts/open';
import {fixedPapers, mockHistory, seriesForStudent} from '@/lib/attempts/tests-catalogue';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {TestsScreen} from '@/components/tests/TestsScreen';
import {TESTS_TABS, type TestsTab} from '@/components/tests/tabs';

/**
 * Tests (v2 §3): Mock test · Papers · Test series. Everything here opens in
 * the board-style exam screen; untimed practice is its own menu item.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('tests');
  return {title: t('title')};
}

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
  const now = new Date();

  const [papers, series, history, open] = await Promise.all([
    fixedPapers(context),
    seriesForStudent(context, now),
    mockHistory(user.id),
    openTimedAttempts(user.id, now),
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
  const marksOf = (row: {score: number; totalMarks: number; pending: boolean}) =>
    row.pending
      ? t('scoreSoFar', {score: row.score, total: row.totalMarks})
      : t('scoreOf', {score: row.score, total: row.totalMarks});

  const openMock = open.find((entry) => entry.kind === PaperKind.FULL_MOCK);

  const record =
    history.fullMocks === 0
      ? null
      : [
          t('satTimes', {count: history.fullMocks}),
          history.best ? t('bestShort', {score: marksOf(history.best)}) : null,
          history.latest && history.latest.attemptId !== history.best?.attemptId
            ? t('latestShort', {score: marksOf(history.latest)})
            : null,
          history.best?.pending || history.latest?.pending ? t('q7q8Pending') : null,
        ]
          .filter(Boolean)
          .join(' · ');

  const initialTab: TestsTab = TESTS_TABS.find((value) => value === tab) ?? 'mock';

  return (
    <TestsScreen
      initialTab={initialTab}
      open={open.map((entry) => ({
        attemptId: entry.attemptId,
        title: entry.title,
        status:
          entry.secondsLeft === null
            ? t('notStartedYet')
            : entry.secondsLeft >= 3600
              ? t('timeLeftHours', {
                  hours: Math.floor(entry.secondsLeft / 3600),
                  minutes: Math.floor((entry.secondsLeft % 3600) / 60),
                })
              : t('timeLeftMinutes', {minutes: Math.max(1, Math.floor(entry.secondsLeft / 60))}),
      }))}
      mock={{
        title: t('mockTitle', {stream: context.streamName}),
        meta: meta(context.blueprint.totalMarks, context.blueprint.durationMin),
        record,
        // Under way: Start would only bring it back, so it says so.
        resume: openMock !== undefined && openMock.begun && openMock.secondsLeft !== null,
      }}
      history={history.rows.map((row) => ({
        attemptId: row.attemptId,
        title: row.title,
        date: format.dateTime(row.submittedAt, {
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit',
        }),
        score: marksOf(row),
        pending: row.pending,
      }))}
      papers={papers.map((paper) => ({
        id: paper.id,
        kind: paper.kind,
        title: paper.title,
        built: paper.built,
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
          reason:
            item.state === 'closed'
              ? t('seriesMissed', {date: day(item.closesAt)})
              : item.state === 'upcoming'
                ? t('seriesOpensIn', {when: format.relativeTime(item.opensAt, now)})
                : null,
          last: score(item.lastScore, item.totalMarks, item.lastPending),
          resume: item.inProgressId !== null,
        })),
      }))}
    />
  );
}
