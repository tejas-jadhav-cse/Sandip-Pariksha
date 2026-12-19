/**
 * Client-safe view models for the checking screen.
 *
 * A separate file from `lib/checking/service.ts` so a client component can
 * import the shapes without dragging Prisma and the scoring engine into the
 * browser bundle.
 */

export interface CheckingQuestionView {
  questionId: string;
  label: string;
  section: string;
  body: string;
  marks: number;
  chapterName: string;
  modelAnswer: string | null;
  markingPoints: string[];
  isCode: boolean;
}

export interface QueueQuestionView {
  questionId: string;
  label: string;
  remaining: number;
  total: number;
  /** Where the sidebar row goes. Defaults to the same paper's question. */
  href?: string;
}

export interface AnswerView {
  attemptId: string;
  questionId: string;
  index: number;
  count: number;
  studentName: string | null;
  answer: string;
  timeSpentS: number;
  marksAwarded: number | null;
  remark: string | null;
  isCode: boolean;
  orOption: number | null;
  hints: {text: string; found: boolean}[];
  /** False when Q7's five-of-eight or Q8's better-of-two leaves it out. */
  counts: boolean;
  /** The student has been told a total, so a change is a re-check (spec §9.3). */
  released: boolean;
}

export interface QuestionRowView {
  questionId: string;
  section: string;
  preview: string;
  chapterName: string;
  marks: number;
  pending: number;
  checked: number;
  papers: number;
}

export interface FilterOptionsView {
  streams: {id: string; name: string}[];
  batches: {id: string; name: string}[];
  kinds: string[];
}

export interface CheckingScreenProps {
  view: {
    paperId: string;
    paperTitle: string;
    /** Where Save-and-next goes back to: a paper's question, or a question. */
    basePath?: string;
    /** The queue's filters, kept on every step through the answers. */
    baseQuery?: Record<string, string>;
    question: CheckingQuestionView;
    questions: QueueQuestionView[];
    answer: AnswerView | null;
    lockedBy: {name: string} | null;
    checked: number;
    total: number;
    /** Opened to change a mark that has already been given (spec §9.3). */
    reviewing: boolean;
    /** An answer before this one exists, so Previous can go there. */
    hasPrevious: boolean;
  };
}
