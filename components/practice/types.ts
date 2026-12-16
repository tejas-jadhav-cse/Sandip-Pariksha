import type {QuestionTypeCode} from '@/lib/questions/definition';

/**
 * What the practice screens receive.
 *
 * Declared here rather than imported from `lib/attempts/service` so the client
 * bundle carries no Prisma types, and so the page's mapping is an assignment
 * TypeScript checks — the same arrangement as `components/questions/types.ts`.
 *
 * Nothing here can answer a question. `result` is filled only for a question
 * the student has already answered, by the server, after it checked.
 */

export type {QuestionTypeCode};

export type PaperKindCode =
  | 'FULL_MOCK'
  | 'MODEL'
  | 'PYQ'
  | 'SERIES'
  | 'LIVE'
  | 'CUSTOM'
  | 'CHAPTER'
  | 'CONCEPT'
  | 'QUICK'
  | 'PRACTICE';

export type SectionCodeView = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'Q6' | 'Q7' | 'Q8A' | 'Q8B';

export interface CorrectAnswerShown {
  text?: string;
  bool?: boolean;
  indexes?: number[];
  pairs?: {questionId: string; rightIndex: number}[];
}

export interface RunnerResult {
  isCorrect: boolean;
  marksAwarded: number;
  marksPossible: number;
  correct: CorrectAnswerShown;
  explanation: string | null;
}

export interface RunnerPair {
  questionId: string;
  left: string;
  marks: number;
}

export interface RunnerQuestion {
  questionId: string;
  section: SectionCodeView;
  number: number;
  type: QuestionTypeCode;
  body: string;
  marks: number;
  codeLanguage: string | null;
  orGroup: number | null;
  options: string[] | null;
  pairs?: RunnerPair[];
  rightColumn?: string[];
  result: RunnerResult | null;
}

export interface RunnerView {
  attemptId: string;
  paperId: string;
  kind: PaperKindCode;
  title: string;
  instantFeedback: boolean;
  status: 'IN_PROGRESS' | 'SUBMITTED';
  totalMarks: number;
  scoreTotal: number | null;
  questions: RunnerQuestion[];
}

/** The answer a student is part-way through giving, before it is sent. */
export type Draft =
  | {kind: 'text'; value: string}
  | {kind: 'bool'; value: boolean | null}
  | {kind: 'choice'; indexes: number[]}
  | {kind: 'match'; picks: Record<string, number | null>}
  | {kind: 'none'};

export interface PaperCardView {
  id: string;
  kind: PaperKindCode;
  title: string;
  description: string;
  /** "80 marks · 2 h 30" */
  meta: string;
  /** "Best 56 / 80", "Not started" */
  best: string;
  /** Where Start goes. Null when there is nothing to open yet. */
  href: string | null;
  /** True for the kinds that only open on a desktop (spec §1). */
  examScreen: boolean;
  /**
   * A practice chapter: the session sizes on offer — 10, 20 and 30, each
   * capped at what the bank can show. Empty when it has no questions (D-125).
   */
  sessionSizes?: number[];
}

export interface CustomChapterView {
  code: string;
  number: number;
  name: string;
  boardMarks: number;
}

export interface MixRowView {
  section: SectionCodeView;
  label: string;
  marks: number;
  questions: number;
}
