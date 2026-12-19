import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {filterOptions, questionQueue} from '@/lib/checking/by-question';
import {toFilters} from '@/lib/checking/filters';
import {checkingQueue, questionsToCheck, type QueueQuestion} from '@/lib/checking/service';
import {QueueScreen} from '@/components/checking/QueueScreen';
import {QuestionQueue, QueueTabs} from '@/components/checking/QuestionQueue';
import {PageFrame} from '@/components/layout/PageFrame';

/**
 * The checking queue (spec §12.3).
 *
 * Two groupings of the same work. BY QUESTION is the default: the same bank
 * question, every answer to it, which is where a mark scheme becomes
 * consistent — and the only grouping that joins up students whose generated
 * mocks are each their own paper (D-60, D-61). BY PAPER is the one spec §12.3
 * describes and the right one for a faculty-built paper.
 *
 * Both count "waiting" with the same rule (lib/checking/pending.ts), so the
 * subtitle here, the dashboard and the sidebar badge show one number.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('checking');
  return {title: t('queueTitle')};
}

export default async function CheckingQueuePage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    stream?: string;
    batch?: string;
    kind?: string;
    since?: string;
  }>;
}) {
  await requireAction('checking.manage');
  const t = await getTranslations('checking');
  const query = await searchParams;
  const view = query.view === 'paper' ? 'paper' : 'question';

  // One frame for both views (D-137): the title, how much is waiting, and the
  // two groupings as the header's tabs.
  const frame = (pending: number, children: React.ReactNode) => (
    <PageFrame
      title={t('queueTitle')}
      subtitle={pending > 0 ? t('queueSubtitle', {count: pending}) : t('queueClear')}
      tabs={<QueueTabs view={view} />}
    >
      {children}
    </PageFrame>
  );

  if (view === 'paper') {
    const papers = await checkingQueue();
    const questionsByPaper: Record<string, QueueQuestion[]> = {};
    for (const paper of papers) {
      questionsByPaper[paper.paperId] = (await questionsToCheck(paper.paperId)).filter(
        (question) => question.total > 0,
      );
    }

    return frame(
      papers.reduce((sum, paper) => sum + paper.pending, 0),
      <QueueScreen papers={papers} questionsByPaper={questionsByPaper} />,
    );
  }

  const filters = toFilters(query);
  const [rows, options] = await Promise.all([questionQueue(filters), filterOptions()]);

  return frame(
    rows.reduce((sum, row) => sum + row.pending, 0),
    <QuestionQueue
      rows={rows}
      options={options}
      filters={{
        streamId: query.stream,
        batchId: query.batch,
        kind: query.kind,
        since: query.since,
      }}
    />,
  );
}
