import type {QuestionTypeCode} from './definition';

/**
 * What a student is allowed to receive about a question (spec §8.3, §16).
 *
 * The rule has no exceptions before a paper is submitted: **no answer key, no
 * accepted answers, no model answer, no marking points, no explanation.** Not
 * in a prop, not in a `__NEXT_DATA__` blob, not in a field the screen happens
 * not to render — a student with the developer console open reads whatever the
 * server sent, and in a lab exam that is the whole paper.
 *
 * So every student-facing route builds its payload through `toStudentQuestion`
 * rather than by spreading a Prisma row and deleting fields. Picking the few
 * fields that may go out fails safe when the schema grows; deleting the ones
 * that may not fails open, and a new column reaches the browser unnoticed.
 *
 * The shapes are structural rather than Prisma's, so this stays pure and
 * testable, and so a client component can hold the student type.
 */

/** A question as the database has it. */
export interface StoredQuestion {
  id: string;
  type: QuestionTypeCode;
  body: string;
  options: unknown;
  answerKey: unknown;
  acceptedAnswers: readonly string[];
  modelAnswer: string | null;
  markingPoints: readonly string[];
  explanation: string | null;
  marks: number;
  codeLanguage: string | null;
}

/** What goes to the exam screen. */
export interface StudentQuestion {
  id: string;
  type: QuestionTypeCode;
  body: string;
  /** MCQ choices in display order; null for every other type. */
  options: string[] | null;
  marks: number;
  codeLanguage: string | null;
}

/** What goes to the review screen, once the answers have been released. */
export interface ReviewQuestion extends StudentQuestion {
  answerKey: unknown;
  acceptedAnswers: string[];
  modelAnswer: string | null;
  markingPoints: string[];
  explanation: string | null;
}

/** Field names that must never appear in a payload before submission. */
export const SECRET_FIELDS = [
  'answerKey',
  'acceptedAnswers',
  'modelAnswer',
  'markingPoints',
  'explanation',
] as const;

/**
 * The options a student may see.
 *
 * MCQ options are the choices themselves, so they go out. A MATCH item's
 * `options` holds `{distractors}` — spare right-column items that belong to the
 * assembled Q6 question, not to this pair — and the pair's own right item is
 * the answer key, so a MATCH item sends no options at all. The paper engine
 * builds Q6's right column from four pairs and hands it over separately.
 */
function studentOptions(question: StoredQuestion): string[] | null {
  if (question.type === 'MATCH') return null;
  if (!Array.isArray(question.options)) return null;
  return question.options.filter((option): option is string => typeof option === 'string');
}

export function toStudentQuestion(question: StoredQuestion): StudentQuestion {
  return {
    id: question.id,
    type: question.type,
    body: question.body,
    options: studentOptions(question),
    marks: question.marks,
    codeLanguage: question.codeLanguage,
  };
}

/**
 * The same question with the answer attached, for after a paper is submitted.
 *
 * `releaseAnswers` is the faculty switch from the live-exam rules (spec §12.3);
 * with it off a student sees their own answer and their marks but not the key,
 * which is how a paper gets reused with the next division.
 */
export function toReviewQuestion(
  question: StoredQuestion,
  options: {releaseAnswers: boolean},
): StudentQuestion | ReviewQuestion {
  const base = toStudentQuestion(question);
  if (!options.releaseAnswers) return base;

  return {
    ...base,
    answerKey: question.answerKey,
    acceptedAnswers: [...question.acceptedAnswers],
    modelAnswer: question.modelAnswer,
    markingPoints: [...question.markingPoints],
    explanation: question.explanation,
  };
}

/**
 * True when a payload carries nothing a student must not see.
 *
 * Used by the tests, and cheap enough to call from a route handler in
 * development. It looks at keys at every depth, because the leak that matters
 * is the one nested inside something that looked safe.
 */
export function hasNoSecrets(payload: unknown): boolean {
  if (Array.isArray(payload)) return payload.every(hasNoSecrets);
  if (payload === null || typeof payload !== 'object') return true;

  for (const [key, value] of Object.entries(payload)) {
    if ((SECRET_FIELDS as readonly string[]).includes(key)) return false;
    if (!hasNoSecrets(value)) return false;
  }
  return true;
}
