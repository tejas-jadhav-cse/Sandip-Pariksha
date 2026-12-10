import {notFound} from 'next/navigation';
import {requireAction} from '@/lib/auth/current-user';
import {checkingView} from '@/lib/checking/service';
import {CheckingScreen} from '@/components/checking/CheckingScreen';
import type {CheckingScreenProps} from '@/components/checking/types';

/**
 * Checking one question across a class (spec §12.3).
 *
 * `after` is how Save-and-next asks for the following answer: the server
 * picks the next one nobody else has open and takes the lock on it, so two
 * teachers working the same question never land on the same student.
 */

export const dynamic = 'force-dynamic';

export default async function CheckingPage({
  params,
  searchParams,
}: {
  params: Promise<{paperId: string; questionId: string}>;
  searchParams: Promise<{after?: string; review?: string}>;
}) {
  const user = await requireAction('checking.manage');
  const {paperId, questionId} = await params;
  const {after, review} = await searchParams;

  // `review` opens answers that already have a mark, which is how a teacher
  // reaches one to change it (spec §9.3).
  const reviewing = review === '1';
  const view = await checkingView(user, paperId, questionId, {
    after,
    includeChecked: reviewing,
  });
  if (!view) notFound();

  // Only what the screen draws: the server's view carries the model answer
  // and marking points, which a checker needs, but nothing that identifies a
  // student unless names are showing.
  const forBrowser: CheckingScreenProps['view'] = {
    paperId: view.paperId,
    paperTitle: view.paperTitle,
    question: view.question,
    questions: view.questions.map((question) => ({
      questionId: question.questionId,
      label: question.label,
      remaining: question.remaining,
      total: question.total,
    })),
    answer: view.answer
      ? {
          attemptId: view.answer.attemptId,
          questionId: view.answer.questionId,
          index: view.answer.index,
          count: view.answer.count,
          studentName: view.answer.studentName,
          answer: view.answer.answer,
          timeSpentS: view.answer.timeSpentS,
          marksAwarded: view.answer.marksAwarded,
          remark: view.answer.remark,
          isCode: view.answer.isCode,
          orOption: view.answer.orOption,
          hints: view.answer.hints,
        }
      : null,
    lockedBy: view.lockedBy ? {name: view.lockedBy.name} : null,
    checked: view.checked,
    total: view.total,
    reviewing,
  };

  return <CheckingScreen view={forBrowser} />;
}
