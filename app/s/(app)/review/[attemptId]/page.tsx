import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {type PracticeQuestion, practiceView} from '@/lib/attempts/service';
import {manualResponsesFor, shortAttemptFor} from '@/lib/checking/service';
import {manualTotal} from '@/lib/engine/score';
import {scoringRules} from '@/lib/scoring';
import {questionLabel} from '@/components/exam/progress';
import {ReviewScreen} from '@/components/exam/ReviewScreen';
import {type ReviewQuestionView, reviewVerdict} from '@/components/exam/review-types';

/**
 * Reading a submitted paper back (spec §12.2).
 *
 * It uses `practiceView`, which already answers the one question that matters
 * here — has this student earned the right to see the answer yet — and
 * returns `result: null` for every question when they have not. A paper whose
 * answers a teacher has not released therefore shows the student's own work
 * and nothing else, without this page having to know the rule — and shows it
 * neutral, not as a column of red zeros.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('exam');
  return {title: t('reviewTitle')};
}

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

  // Numbered within their section, as the exam screen numbered them.
  const optionsIn = new Map<string, number>();
  for (const question of view.questions) {
    optionsIn.set(question.section, (optionsIn.get(question.section) ?? 0) + 1);
  }
  const seen = new Map<string, number>();

  const questions: ReviewQuestionView[] = view.questions.map((question) => {
    const manual = question.type === 'SHORT' || question.type === 'CODE';
    const correct = question.result?.correct;
    const index = seen.get(question.section) ?? 0;
    seen.set(question.section, index + 1);

    const label = questionLabel(
      question.section,
      index,
      question.section.startsWith('Q8') ? (optionsIn.get(question.section) ?? 0) : 0,
    );

    return {
      questionId: question.questionId,
      section: question.section,
      label:
        label.option === null
          ? t('reviewLabel', {section: question.section, number: label.number})
          : t('reviewLabelOption', {section: question.section, option: label.option}),
      body: question.pairs ? t('matchQuestion') : question.body,
      marks: question.marks,
      marksAwarded: manual
        ? (question.teacherMark?.marksAwarded ?? null)
        : (question.result?.marksAwarded ?? null),
      verdict: reviewVerdict({
        manual,
        teacherMarked: question.teacherMark !== null,
        result: question.result,
      }),
      given: givenText(question, t),
      correct: correct && !question.pairs ? correctText(question, correct, t) : null,
      explanation: question.result?.explanation ?? null,
      remark: question.teacherMark?.remark ?? null,
      pairs: question.pairs ? pairRows(question, correct?.pairs) : null,
      isCode: question.type === 'CODE',
      notCounted: notCounted.has(question.questionId),
    };
  });

  return <ReviewScreen title={view.title} questions={questions} attemptId={attemptId} />;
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
  return '';
}

/**
 * Q6 as the pairs it is: each left item, what the student matched it with,
 * and — once released — the right match.
 */
function pairRows(
  question: PracticeQuestion,
  correct: {questionId: string; rightIndex: number}[] | undefined,
): ReviewQuestionView['pairs'] {
  return (question.pairs ?? []).map((pair) => {
    const given = question.pairsGiven?.find((entry) => entry.questionId === pair.questionId);
    const right = correct?.find((entry) => entry.questionId === pair.questionId);
    return {
      left: pair.left,
      given: given?.given ?? null,
      correct: right ? (question.rightColumn?.[right.rightIndex] ?? null) : null,
      isCorrect: given?.isCorrect ?? null,
    };
  });
}

function correctText(
  question: {options: string[] | null},
  correct: {text?: string; bool?: boolean; indexes?: number[]},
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
  return '';
}
