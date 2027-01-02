import type {QuestionTypeCode} from '@/lib/questions/definition';

/**
 * What the question bank hands to the client.
 *
 * Plain string unions rather than the Prisma enums, for the reason the content
 * screen gives: a client component importing `@prisma/client` pulls the query
 * engine's typings — and, with a careless bundler, its runtime — into the
 * browser. The page checks these against the enums where it builds the views.
 *
 * Type aliases, not interfaces, so they satisfy Astryx `Table`'s
 * `Record<string, unknown>` constraint.
 */

export type DifficultyCode = 'EASY' | 'MEDIUM' | 'HARD';
export type SourceCode = 'FACULTY' | 'PYQ' | 'MODEL_PAPER' | 'TEXTBOOK' | 'SAMPLE';
/** RESERVED is a question held back for a live exam (D-62). */
export type StatusCode = 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED' | 'RESERVED' | 'ARCHIVED';
export type {QuestionTypeCode};

export type QuestionRowView = {
  id: string;
  type: QuestionTypeCode;
  body: string;
  conceptId: string;
  conceptCode: string;
  conceptName: string;
  chapterId: string;
  chapterCode: string;
  chapterName: string;
  streamCode: string;
  marks: number;
  difficulty: DifficultyCode;
  source: SourceCode;
  status: StatusCode;
  codeLanguage: string | null;
  hasImages: boolean;
  /** Live exams that have run with this question in them. */
  liveUses: number;
  updatedAt: string;
};

/** Everything the editor needs to open one question. */
export type QuestionDetailView = QuestionRowView & {
  options: string[] | null;
  distractors: string[];
  answerKey: unknown;
  acceptedAnswers: string[];
  modelAnswer: string | null;
  markingPoints: string[];
  explanation: string | null;
  pyqYear: string | null;
};

export type StreamOption = {
  id: string;
  code: string;
  name: string;
};

export type ChapterOption = {
  id: string;
  streamId: string;
  code: string;
  label: string;
};

export type ConceptOption = {
  id: string;
  chapterId: string;
  code: string;
  label: string;
};

export type FilterOptions = {
  streams: StreamOption[];
  chapters: ChapterOption[];
  concepts: ConceptOption[];
};

/** One chapter's row in the coverage table. */
export type CoverageRowView = {
  chapterId: string;
  chapterCode: string;
  chapterNumber: number;
  chapterName: string;
  cells: {section: string; need: number; have: number}[];
  need: number;
  have: number;
  pending: number;
  shortCells: number;
  percent: number;
};

export type ImportErrorView = {
  key: string;
  sheetName: string;
  rowNumber: number;
  conceptCode: string | null;
  preview: string | null;
  problem: string;
};

export type ImportSheetView = {
  sheetName: string;
  type: QuestionTypeCode;
  totalRows: number;
  ready: number;
  errors: number;
  missingColumns: string[];
};

export type ImportView = {
  id: string;
  fileName: string;
  imagesFileName: string | null;
  totalRows: number;
  ready: number;
  errors: ImportErrorView[];
  sheets: ImportSheetView[];
  ignoredSheets: string[];
  missingImages: string[];
};
