import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {type PracticeQuestion, practiceView} from '@/lib/attempts/service';
import {manualResponsesFor, shortAttemptFor} from '@/lib/checking/service';
import {manualTotal} from '@/lib/engine/score';
import {scoringRules} from '@/lib/scoring';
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

  // Q7's five-of-eight and Q8's better-of-two decide which manual answers
  // counted. A student looking at a sixth Q7 answer with no mark on it should
  // be told why, not left to assume it was lost (spec §9.2).
  const [manualResponses, rules, shortAttempt] = await Promise.all([
    manualResponsesFor(attemptId),
    scoringRules(),
    shortAttemptFor(view.paperId),
  ]);
  const notCounted = new Set(manualTotal(manualResponses, shortAttempt, rules).notCounted);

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
      notCounted: notCounted.has(question.questionId),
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
