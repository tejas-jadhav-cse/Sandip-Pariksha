import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {type PracticeQuestion, practiceView} from '@/lib/attempts/service';
import {ReviewScreen} from '@/components/exam/ReviewScreen';
import type {ReviewQuestionView} from '@/components/exam/review-types';

/**
 * Reading a submitted paper back (spec §12.2).
 *
 * It uses `practiceView`, which already answers the one question that matters
 * here — has this student earned the right to see the answer yet — and
 * returns `result: null` for every question when they have not. A paper whose
 * answers a teacher has not released therefore shows the student's own work
 * and nothing else, without this page having to know the rule.
 */

export const dynamic = 'force-dynamic';

export default async function ReviewPage({params}: {params: Promise<{attemptId: string}>}) {
  const {attemptId} = await params;
  const user = await requireUser(`/s/review/${attemptId}`);
  const t = await getTranslations('exam');

  const view = await practiceView(user, attemptId);
  if (!view || view.status !== 'SUBMITTED') notFound();

  const questions: ReviewQuestionView[] = view.questions.map((question) => {
    const manual = question.type === 'SHORT' || question.type === 'CODE';
    const correct = question.result?.correct;

    return {
      questionId: question.questionId,
      section: question.section,
      body: question.pairs ? t('matchQuestion') : question.body,
      marks: question.marks,
      marksAwarded: question.result?.marksAwarded ?? null,
      verdict: manual ? 'pending' : question.result?.isCorrect ? 'correct' : 'wrong',
      given: givenText(question, t),
      correct: correct ? correctText(question, correct, t) : null,
      explanation: question.result?.explanation ?? null,
      isCode: question.type === 'CODE',
      bookmarked: question.bookmarked,
    };
  });

  return <ReviewScreen title={view.title} questions={questions} />;
}

type Translate = Awaited<ReturnType<typeof getTranslations<'exam'>>>;

/** What the student put, as a sentence rather than an index. */
function givenText(question: PracticeQuestion, t: Translate): string {
  const given = question.given;
  if (given.kind === 'text') return given.value;
  if (given.kind === 'bool') return given.value ? t('true') : t('false');
  if (given.kind === 'choice') {
    return given.indexes
      .map((index) => question.options?.[index] ?? '')
      .filter(Boolean)
      .join(', ');
  }
  if (question.pairs) return t('seeThePairs');
  return '';
}

function correctText(
  question: {options: string[] | null; pairs?: unknown; rightColumn?: string[]},
  correct: {text?: string; bool?: boolean; indexes?: number[]; pairs?: {rightIndex: number}[]},
  t: Translate,
): string {
  if (correct.text !== undefined) return correct.text;
  if (correct.bool !== undefined) return correct.bool ? t('true') : t('false');
  if (correct.indexes) {
    return correct.indexes
      .map((index) => question.options?.[index] ?? '')
      .filter(Boolean)
      .join(', ');
  }
  if (correct.pairs) {
    return correct.pairs
      .map((pair) => question.rightColumn?.[pair.rightIndex] ?? '')
      .filter(Boolean)
      .join(' · ');
  }
  return '';
}
