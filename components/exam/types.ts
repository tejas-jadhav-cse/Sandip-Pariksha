import type {SectionCode} from '@/lib/engine/blueprint';
import type {QuestionTypeCode} from '@/lib/questions/definition';

/**
 * Client-safe view models for the exam screen.
 *
 * A separate file from `lib/attempts/exam.ts` so that a client component can
 * import the shapes without dragging Prisma, the queue and the scoring engine
 * into the browser bundle — and so that anything carrying an answer key simply
 * has no type here to arrive in (spec §8.3).
 */

export type {SectionCode, QuestionTypeCode};

export type ExamAnswer =
  | {kind: 'text'; value: string}
  | {kind: 'bool'; value: boolean}
  | {kind: 'choice'; indexes: number[]}
  | {kind: 'match'; picks: Record<string, number | null>}
  | {kind: 'none'};

/** One bank question's answer, as the save route takes it. */
export type SavedAnswer =
  | {kind: 'text'; value: string}
  | {kind: 'bool'; value: boolean}
  | {kind: 'choice'; indexes: number[]}
  | {kind: 'match'; rightIndex: number}
  | {kind: 'none'};

export interface ExamPair {
  questionId: string;
  left: string;
  marks: number;
}

export interface ExamQuestionView {
  questionId: string;
  section: SectionCode;
  number: number;
  type: QuestionTypeCode;
  body: string;
  marks: number;
  codeLanguage: string | null;
  orGroup: number | null;
  options: string[] | null;
  pairs?: ExamPair[];
  rightColumn?: string[];
  answer: ExamAnswer;
  markedReview: boolean;
  visited: boolean;
  timeSpentS: number;
}

export interface ExamSectionView {
  code: SectionCode;
  name: string;
  questions: ExamQuestionView[];
}

export interface ExamSettingsView {
  integrity: boolean;
  warningLimit: number;
  autoSubmitOnLimit: boolean;
}

/**
 * How many Q7 answers count and which (spec §9.2): the blueprint's "attempt
 * any 5" and the super admin's first-attempted / best rule.
 */
export interface ExamRulesView {
  shortAttempt: number;
  q7Counted: 'FIRST_ATTEMPTED' | 'BEST';
}

/**
 * What the board's client prints under its blue band (owner, 20 Dec 2026):
 * Seat No (the PRN), Index No (the roll number), Batch, Subject Code (97
 * Science, 99 Commerce), Paper ID, and "DEMO" on anything that is not a live
 * exam.
 */
export interface ExamBoardView {
  seatNo: string;
  indexNo: string;
  batch: string;
  subjectCode: string;
  paperId: string;
  isDemo: boolean;
}

/** The college's mark for the top bar: from the branding, never a literal. */
export interface ExamBrandView {
  appName: string;
  collegeName: string;
  logoPath: string | null;
}

export interface ExamPaperView {
  attemptId: string;
  title: string;
  totalMarks: number;
  deadlineAt: string | null;
  serverNow: string;
  student: {name: string; prn: string; className: string};
  subject: string;
  sections: ExamSectionView[];
  settings: ExamSettingsView;
  rules: ExamRulesView;
  warnings: number;
  board: ExamBoardView;
}

/**
 * The instructions page's paper: what it is, without a single question in
 * it. A timed paper's questions reach the browser only once its clock has
 * started (`beginAttempt`).
 */
export interface ExamIntroView {
  attemptId: string;
  title: string;
  subject: string;
  totalMarks: number;
  durationMin: number | null;
  sectionCount: number;
  questionCount: number;
  /** The paper has Q7 or Q8, which a teacher marks. */
  hasManual: boolean;
  settings: ExamSettingsView;
  board: ExamBoardView;
  studentName: string;
}

/** Has this control got an answer in it? The palette's whole question. */
export function isAnswered(answer: ExamAnswer): boolean {
  switch (answer.kind) {
    case 'text':
      return answer.value.trim().length > 0;
    case 'bool':
      // A stored `false` is a real answer — the student picked False. An
      // unanswered Q2 is `{kind: 'none'}`, never `{kind: 'bool'}`; getting
      // that wrong once marked all ten Q2 questions answered on page one.
      return true;
    case 'choice':
      return answer.indexes.length > 0;
    case 'match':
      return Object.values(answer.picks).some((pick) => pick !== null);
    default:
      return false;
  }
}

/** The empty state for a control, by type. */
export function emptyAnswer(question: ExamQuestionView): ExamAnswer {
  switch (question.type) {
    case 'FIB':
    case 'SHORT':
    case 'CODE':
      return {kind: 'text', value: ''};
    case 'TF':
      // Not `{kind: 'bool', value: false}`: an untouched Q2 is unanswered,
      // not an answer of False.
      return {kind: 'none'};
    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3':
      return {kind: 'choice', indexes: []};
    case 'MATCH':
      return {
        kind: 'match',
        picks: Object.fromEntries((question.pairs ?? []).map((pair) => [pair.questionId, null])),
      };
    default:
      return {kind: 'none'};
  }
}

/**
 * One control's answer, split into the bank answers the save route stores.
 *
 * Q6 is four bank questions behind one control (D-16); everything else is one.
 */
export function toSavedAnswers(
  question: ExamQuestionView,
  answer: ExamAnswer,
): {questionId: string; answer: SavedAnswer}[] {
  if (answer.kind === 'match') {
    return (question.pairs ?? []).map((pair) => {
      const pick = answer.picks[pair.questionId];
      return {
        questionId: pair.questionId,
        answer:
          pick === null || pick === undefined
            ? ({kind: 'none'} as const)
            : ({kind: 'match', rightIndex: pick} as const),
      };
    });
  }

  if (answer.kind === 'text' && answer.value.trim() === '') {
    return [{questionId: question.questionId, answer: {kind: 'none'}}];
  }

  return [{questionId: question.questionId, answer}];
}

/** Every bank question behind one screen control. */
export function bankIdsOf(question: ExamQuestionView): string[] {
  return question.pairs ? question.pairs.map((pair) => pair.questionId) : [question.questionId];
}
