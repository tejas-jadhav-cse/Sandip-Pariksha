import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {checkingView} from '@/lib/checking/service';
import {CheckingScreen} from '@/components/checking/CheckingScreen';
import type {CheckingScreenProps} from '@/components/checking/types';

/**
 * Checking one question across a class (spec §12.3).
 *
 * `after` is how Save-and-next and Skip ask for the following answer, and
 * `before` how Previous asks for the one behind: the server picks the next one
 * nobody else has open and takes the lock on it, so two teachers working the
 * same question never land on the same student.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('checking');
  return {title: t('pageTitle')};
}

export default async function CheckingPage({
  params,
  searchParams,
}: {
  params: Promise<{paperId: string; questionId: string}>;
  searchParams: Promise<{after?: string; before?: string; review?: string}>;
}) {
  const user = await requireAction('checking.manage');
  const {paperId, questionId} = await params;
  const {after, before, review} = await searchParams;

  // `review` opens answers that already have a mark, which is how a teacher
  // reaches one to change it (spec §9.3).
  const reviewing = review === '1';
  const view = await checkingView(user, paperId, questionId, {
    after,
    before,
    includeChecked: reviewing,
  });
  if (!view) notFound();

  // Only what the screen draws: the model answer and marking points a
  // checker needs, and the student's name for the "Hide names" toggle, which
  // is on by default (D-59).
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
          counts: view.answer.counts,
          released: view.answer.released,
        }
      : null,
    lockedBy: view.lockedBy ? {name: view.lockedBy.name} : null,
    checked: view.checked,
    total: view.total,
    reviewing,
    hasPrevious: view.hasPrevious,
  };

  return <CheckingScreen view={forBrowser} />;
}
