import {getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {filterOptions, questionQueue, type QuestionFilters} from '@/lib/checking/by-question';
import {checkingQueue, questionsToCheck, type QueueQuestion} from '@/lib/checking/service';
import {QueueScreen} from '@/components/checking/QueueScreen';
import {QuestionQueue, QueueTabs} from '@/components/checking/QuestionQueue';
import {PageFrame} from '@/components/layout/PageFrame';
import type {PaperKind} from '@prisma/client';

/**
 * The checking queue (spec §12.3).
 *
 * Two groupings of the same work. BY QUESTION is the default: the same bank
 * question, every answer to it, which is where a mark scheme becomes
 * consistent — and the only grouping that joins up students whose generated
 * mocks are each their own paper (D-60, D-61). BY PAPER is the one spec §12.3
 * describes and the right one for a faculty-built paper.
 */

export const dynamic = 'force-dynamic';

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

/** Turns the URL's filters into the ones the queue takes (D-43). */
export function toFilters(query: {
  stream?: string;
  batch?: string;
  kind?: string;
  since?: string;
}): QuestionFilters {
  const days = Number(query.since);

  return {
    streamId: query.stream || undefined,
    batchId: query.batch || undefined,
    kind: (query.kind as PaperKind) || undefined,
    since:
      Number.isFinite(days) && days > 0
        ? new Date(Date.now() - days * 24 * 60 * 60 * 1000)
        : undefined,
  };
}
