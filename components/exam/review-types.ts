/**
 * What a review row carries (spec §12.2).
 *
 * Flattened on the server into plain strings, so the client component never
 * has to reason about option indexes or a shuffled right column — and so that
 * a question whose answer has not been released simply has `correct: null`
 * rather than a field the browser could read (spec §8.3).
 */
export type ReviewVerdict =
  /** Full marks. */
  | 'correct'
  /** Some marks: one right option of two, three pairs of four. */
  | 'partial'
  | 'wrong'
  /** Q7/Q8 a teacher has marked: "1½ / 2", neither right nor wrong. */
  | 'checked'
  /** Q7/Q8 still with a teacher. */
  | 'pending'
  /** Objective, but the teacher has not released the answers yet. */
  | 'unreleased';

export interface ReviewPairView {
  left: string;
  /** What the student matched it with, or null when left blank. */
  given: string | null;
  /** The right match, once released. */
  correct: string | null;
  isCorrect: boolean | null;
}

export interface ReviewQuestionView {
  questionId: string;
  section: string;
  /** "Q4 · Question 3", "Q8A · Option 2". */
  label: string;
  body: string;
  marks: number;
  marksAwarded: number | null;
  verdict: ReviewVerdict;
  /** What the student wrote or picked, as text. */
  given: string;
  /** The right answer, where it has been released. */
  correct: string | null;
  explanation: string | null;
  /** A teacher's note on a Q7/Q8 answer, once marked. */
  remark: string | null;
  /** Q6: the four pairs, each with what was matched. */
  pairs: ReviewPairView[] | null;
  isCode: boolean;
  /**
   * An answer the board's own rules leave out: Q7's sixth onward, or the
   * weaker of two Q8 options (spec §9.2). Shown rather than hidden — the
   * student wrote it, and they should see that it was not what cost them.
   */
  notCounted: boolean;
}

/** Can "Wrong only" find this one? Only a released objective miss can. */
export function isMiss(question: Pick<ReviewQuestionView, 'verdict'>): boolean {
  return question.verdict === 'wrong' || question.verdict === 'partial';
}

/**
 * One question's verdict on the review page.
 *
 * Q7/Q8 are a teacher's: "checked" once marked, "pending" until then — never
 * "awaiting check" forever. An objective question whose answer is not
 * released yet is "unreleased", drawn neutral: before this, a missing verdict
 * read as wrong and every question showed a red "0 of 1".
 */
export function reviewVerdict(question: {
  manual: boolean;
  teacherMarked: boolean;
  /** The released verdict, or null when the answers are not out yet. */
  result: {isCorrect: boolean; marksAwarded: number} | null;
}): ReviewVerdict {
  if (question.manual) return question.teacherMarked ? 'checked' : 'pending';
  if (!question.result) return 'unreleased';
  if (question.result.isCorrect) return 'correct';
  return question.result.marksAwarded > 0 ? 'partial' : 'wrong';
}
