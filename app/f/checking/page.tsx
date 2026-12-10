import {requireAction} from '@/lib/auth/current-user';
import {checkingQueue, questionsToCheck, type QueueQuestion} from '@/lib/checking/service';
import {QueueScreen} from '@/components/checking/QueueScreen';

/**
 * The checking queue (spec §12.3).
 *
 * Q1–Q6 are marked the moment a paper is submitted; these twenty marks are a
 * person's, and until somebody does them a student has no total out of
 * eighty. This page is that work, listed by paper and then by question.
 */

export const dynamic = 'force-dynamic';

export default async function CheckingQueuePage() {
  await requireAction('checking.manage');

  const papers = await checkingQueue();

  const questionsByPaper: Record<string, QueueQuestion[]> = {};
  for (const paper of papers) {
    questionsByPaper[paper.paperId] = (await questionsToCheck(paper.paperId)).filter(
      (question) => question.total > 0,
    );
  }

  return <QueueScreen papers={papers} questionsByPaper={questionsByPaper} />;
}
