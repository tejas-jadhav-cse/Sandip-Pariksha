/**
 * What the content manager hands to the client.
 *
 * Plain string unions rather than the Prisma enums: importing `@prisma/client`
 * into a client component would pull the whole query engine's typings — and in
 * a bundler that is not careful, its runtime — into the browser. The unions
 * below are checked against the enums where the page builds these views.
 *
 * Type aliases, not interfaces, so they satisfy Astryx `Table`'s
 * `Record<string, unknown>` constraint.
 */

export type SlotCode =
  | 'CHAPTER_MINDMAP'
  | 'CHAPTER_NOTES'
  | 'CHAPTER_PRACTICAL'
  | 'CONCEPT_MINDMAP'
  | 'CONCEPT_EXPLANATION'
  | 'CONCEPT_EXTRA';

/**
 * A content item's publication state.
 *
 * Deliberately narrower than Prisma's `PubStatus`, which also carries
 * RESERVED — that one is for questions held back for a live exam (D-62) and
 * means nothing for a PDF.
 */
export type ContentStatus = 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED' | 'ARCHIVED';

export type SlotItemView = {
  id: string;
  title: string;
  mime: string;
  sizeBytes: number;
  status: ContentStatus;
  version: number;
  allowDownload: boolean;
  hasExtractedText: boolean;
  updatedAt: string;
};

/** One line of the chapter's slot table: a slot, filled or not. */
export type SlotRowView = {
  /** Unique per row: the owner and the slot together. */
  key: string;
  owner: 'chapter' | 'concept';
  ownerId: string;
  /** "Chapter" or "3.2.1 · onclick event". */
  ownerLabel: string;
  ownerCode: string;
  slot: SlotCode;
  item: SlotItemView | null;
};

export type ChapterSummaryView = {
  id: string;
  code: string;
  number: number;
  name: string;
  filled: number;
  published: number;
  total: number;
  percent: number;
  concepts: number;
  /** Approved questions on hand, against what one full paper would need. */
  questionsHave: number;
  questionsNeed: number;
};

export type StreamOptionView = {
  streamId: string;
  streamCode: string;
  streamName: string;
  standardNumber: number;
  standardIsLive: boolean;
};

export type ContentManagerData = {
  versionId: string;
  versionLabel: string;
  streamId: string;
  streamName: string;
  /** Which subject the chapters below belong to (M10A §2.1). */
  subjectName: string;
  chapters: ChapterSummaryView[];
  /** Chapter id → every slot under it, chapter slots first. */
  rowsByChapter: Record<string, SlotRowView[]>;
};
