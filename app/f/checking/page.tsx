import {Stack} from '@astryxdesign/core/Stack';
import {requireAction} from '@/lib/auth/current-user';
import {filterOptions, questionQueue, type QuestionFilters} from '@/lib/checking/by-question';
import {checkingQueue, questionsToCheck, type QueueQuestion} from '@/lib/checking/service';
import {QueueScreen} from '@/components/checking/QueueScreen';
import {QuestionQueue, QueueHeading, QueueTabs} from '@/components/checking/QuestionQueue';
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
  const query = await searchParams;
  const view = query.view === 'paper' ? 'paper' : 'question';

  if (view === 'paper') {
    const papers = await checkingQueue();
    const questionsByPaper: Record<string, QueueQuestion[]> = {};
    for (const paper of papers) {
      questionsByPaper[paper.paperId] = (await questionsToCheck(paper.paperId)).filter(
        (question) => question.total > 0,
      );
    }

    return (
      <Stack gap={4}>
        <QueueHeading />
        <QueueTabs view="paper" />
        <QueueScreen papers={papers} questionsByPaper={questionsByPaper} />
      </Stack>
    );
  }

  const filters = toFilters(query);
  const [rows, options] = await Promise.all([questionQueue(filters), filterOptions()]);

  return (
    <Stack gap={4}>
      <QueueHeading />
      <QueueTabs view="question" />
      <QuestionQueue
        rows={rows}
        options={options}
        filters={{
          streamId: query.stream,
          batchId: query.batch,
          kind: query.kind,
          since: query.since,
        }}
      />
    </Stack>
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
