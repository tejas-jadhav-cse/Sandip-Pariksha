/**
 * What a review row carries (spec §12.2).
 *
 * Flattened on the server into plain strings, so the client component never
 * has to reason about option indexes or a shuffled right column — and so that
 * a question whose answer has not been released simply has `correct: null`
 * rather than a field the browser could read (spec §8.3).
 */
export interface ReviewQuestionView {
  questionId: string;
  section: string;
  body: string;
  marks: number;
  marksAwarded: number | null;
  /** "pending" is Q7 and Q8 before a teacher has marked them. */
  verdict: 'correct' | 'wrong' | 'pending';
  /** What the student wrote or picked, as text. */
  given: string;
  /** The right answer, where it has been released. */
  correct: string | null;
  explanation: string | null;
  isCode: boolean;
  bookmarked: boolean;
}
