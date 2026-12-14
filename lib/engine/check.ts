/**
 * Checking one displayed question (v2 §4) — the ONE implementation, used on
 * both sides.
 *
 * The exam screen's saves go through `toCanonicalAnswer` on the server and
 * are scored by `scoreAuto` at submit. Practice now checks in the browser, and
 * it does so by calling these same two functions on the same data: there is
 * no second copy of "what counts as a right answer" to drift. The unit test
 * `tests/unit/check-agreement.test.ts` drives every question type through
 * both paths and asserts they agree.
 *
 * Pure — no database, no settings lookup — so the browser can import it.
 */
import type {QuestionTypeCode} from '../questions/definition';
import {type ScoringRules, acceptedSpellings, scoreAuto} from './score';
import {type ViewQuestion, optionOrder, toCanonicalIndex, toCanonicalIndexes} from './view';

/** What the screen sends: positions in DISPLAY order. */
export type DisplayAnswer =
  | {kind: 'text'; value: string}
  | {kind: 'bool'; value: boolean}
  | {kind: 'choice'; indexes: number[]}
  | {kind: 'match'; rightIndex: number}
  | {kind: 'none'};

export interface AnswerInput {
  questionId: string;
  answer: DisplayAnswer;
}

/** A bank question with its key — what checking needs and nothing more. */
export interface KeyedQuestion {
  id: string;
  type: QuestionTypeCode;
  options: unknown;
  answerKey: unknown;
  acceptedAnswers: string[];
  marks: number;
  explanation: string | null;
}

/** What the right answer was, in the space the screen is drawing in. */
export interface CorrectAnswerView {
  text?: string;
  bool?: boolean;
  /** Display indexes, so the screen can tick them without re-ordering. */
  indexes?: number[];
  pairs?: {questionId: string; rightIndex: number}[];
}

/** Maps what the screen sent into what the bank means (spec §8.2). */
export function toCanonicalAnswer(
  answer: DisplayAnswer,
  question: {id: string; type: QuestionTypeCode; options: unknown},
  seed: number,
  rightColumn: readonly string[],
): string | boolean | number | number[] | null {
  switch (answer.kind) {
    case 'none':
      return null;
    case 'text':
      return answer.value;
    case 'bool':
      return answer.value;
    case 'match':
      return rightColumn[answer.rightIndex] ?? null;
    case 'choice': {
      const count = Array.isArray(question.options) ? question.options.length : 0;
      const order = optionOrder(seed, question.id, count);
      if (question.type === 'MCQ1') {
        return toCanonicalIndex(order, answer.indexes[0] ?? -1);
      }
      return toCanonicalIndexes(order, answer.indexes);
    }
  }
}

export function scorable(question: KeyedQuestion) {
  return {
    type: question.type,
    answerKey: question.answerKey,
    acceptedAnswers: question.acceptedAnswers,
    marks: question.marks,
  };
}

export function correctAnswerView(
  ids: readonly string[],
  byId: ReadonlyMap<string, KeyedQuestion>,
  seed: number,
  shown: Pick<ViewQuestion, 'rightColumn'>,
): CorrectAnswerView {
  const first = byId.get(ids[0]!);
  if (!first) return {};

  switch (first.type) {
    case 'FIB':
      return {text: acceptedSpellings(scorable(first))[0] ?? ''};
    case 'TF':
      return {bool: first.answerKey === true};
    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3': {
      const count = Array.isArray(first.options) ? first.options.length : 0;
      const order = optionOrder(seed, first.id, count);
      const canonical = Array.isArray(first.answerKey)
        ? (first.answerKey as number[])
        : typeof first.answerKey === 'number'
          ? [first.answerKey]
          : [];
      // order[display] = canonical, so the screen's index is the position of
      // the canonical one inside the order.
      return {indexes: canonical.map((index) => order.indexOf(index)).filter((i) => i >= 0)};
    }
    case 'MATCH': {
      const right = shown.rightColumn ?? [];
      return {
        pairs: ids.map((id) => {
          const question = byId.get(id);
          const key = typeof question?.answerKey === 'string' ? question.answerKey : '';
          return {questionId: id, rightIndex: right.indexOf(key)};
        }),
      };
    }
    default:
      return {};
  }
}

export interface QuestionCheck {
  isCorrect: boolean;
  marksAwarded: number;
  marksPossible: number;
  correct: CorrectAnswerView;
  explanation: string | null;
  /** Per bank question: Q6 is four of them behind one screen control (D-16). */
  perQuestion: {questionId: string; isCorrect: boolean; marksAwarded: number}[];
}

/**
 * Checks one displayed question: map to canonical, score, and say what the
 * right answer was. A bank question with no input scores zero.
 */
export function checkShown(
  shown: ViewQuestion,
  inputs: readonly AnswerInput[],
  byId: ReadonlyMap<string, KeyedQuestion>,
  seed: number,
  rules: ScoringRules,
): QuestionCheck {
  const ids = shown.pairs ? shown.pairs.map((pair) => pair.questionId) : [shown.questionId];
  const given = new Map(inputs.map((input) => [input.questionId, input.answer]));

  const perQuestion = ids.map((id) => {
    const question = byId.get(id);
    if (!question) return {questionId: id, isCorrect: false, marksAwarded: 0};
    const canonical = toCanonicalAnswer(
      given.get(id) ?? {kind: 'none'},
      question,
      seed,
      shown.rightColumn ?? [],
    );
    const score = scoreAuto(scorable(question), canonical, rules);
    return {
      questionId: id,
      isCorrect: score?.isCorrect ?? false,
      marksAwarded: score?.marksAwarded ?? 0,
    };
  });

  return {
    isCorrect: perQuestion.every((entry) => entry.isCorrect),
    marksAwarded: perQuestion.reduce((total, entry) => total + entry.marksAwarded, 0),
    marksPossible: ids.reduce((total, id) => total + (byId.get(id)?.marks ?? 0), 0),
    correct: correctAnswerView(ids, byId, seed, shown),
    explanation: byId.get(ids[0]!)?.explanation ?? null,
    perQuestion,
  };
}
