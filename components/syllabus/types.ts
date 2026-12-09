import type {Blueprint} from '@/lib/engine/blueprint';

/**
 * What the syllabus screens hand to the client.
 *
 * Type aliases rather than interfaces: Astryx's `Table` is generic over
 * `Record<string, unknown>`, and an interface has no index signature, so a view
 * model written as one will not fit a column list (M3 learned this the hard
 * way).
 *
 * Dates arrive as ISO strings. A server component may hand a `Date` across the
 * boundary, but then the same shape cannot be built in a test or an action
 * without one, and the formatting ends up in two places.
 */

export type StreamCardView = {
  streamId: string;
  streamCode: string;
  streamName: string;
  boardSubjectCode: string | null;
  standardNumber: number;
  standardIsLive: boolean;
  siblingNames: string[];
  activeVersionLabel: string | null;
  chapters: number;
  concepts: number;
  approvedQuestions: number;
};

export type VersionView = {
  id: string;
  label: string;
  standardNumber: number;
  status: 'DRAFT' | 'ACTIVE' | 'RETIRED';
  chapters: number;
  topics: number;
  concepts: number;
};

export type BlueprintEditorView = {
  streamId: string;
  streamCode: string;
  streamName: string;
  versionId: string;
  versionLabel: string;
  chapters: {code: string; number: number; name: string}[];
  blueprint: Blueprint;
};

/** One row of the import review's error table. */
export type SyllabusErrorView = {
  rowNumber: number;
  conceptNo: string | null;
  conceptName: string | null;
  problem: string;
};

/** A chapter in the review tree, flattened enough to render without recursion. */
export type ReviewChapterView = {
  streamCode: string;
  code: string;
  number: number;
  name: string;
  topics: number;
  concepts: number;
};

export type SyllabusImportView = {
  id: string;
  fileName: string;
  totalRows: number;
  standard: number | null;
  chapters: number;
  topics: number;
  concepts: number;
  streamCodes: string[];
  reviewChapters: ReviewChapterView[];
  errors: SyllabusErrorView[];
  missingColumns: string[];
  takenLabels: string[];
  /** The label the form starts with: next year, or the file name's year. */
  suggestedLabel: string;
};
