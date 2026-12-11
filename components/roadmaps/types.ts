/**
 * What the roadmap screens receive.
 *
 * Plain data shaped on the server, as everywhere else: a client component
 * that took Prisma rows would be one import away from shipping a teacher's
 * unpublished draft to a student's browser.
 */

export type RoadmapStatusCode =
  'EMPTY' | 'PROCESSING' | 'NEEDS_REVIEW' | 'LIVE' | 'ARCHIVED' | 'FAILED';

export interface SlotView {
  key: string;
  kind: 'COMPLETE' | 'CHAPTER';
  chapterId: string | null;
  chapterNumber: number | null;
  title: string;
  status: RoadmapStatusCode;
  documentId: string | null;
  revision: number | null;
  /** "9 · 37 · 96", as the poster states its own structure. */
  structure: string | null;
  /** What the count check made of it — the row's one-line verdict. */
  check: {tone: 'ok' | 'warn' | 'none'; text: string};
  nodes: number;
  warnings: string[];
}

export interface RoadmapsScreenView {
  streams: {id: string; code: string; name: string}[];
  streamId: string;
  slots: SlotView[];
}

export interface ReviewNodeView {
  id: string;
  key: string;
  parentId: string | null;
  level: string;
  label: string;
  sectionCode: string | null;
  summary: string | null;
  box: {x: number; y: number; w: number; h: number};
  confidence: number;
  depth: number;
  children: number;
}

export interface ReviewScreenView {
  documentId: string;
  title: string;
  kind: 'COMPLETE' | 'CHAPTER';
  status: RoadmapStatusCode;
  revision: number;
  width: number;
  height: number;
  imageWidth: number;
  imageHeight: number;
  /** Protected in every view (R-1). */
  creditsBox: {x: number; y: number; w: number; h: number};
  creditsText: string | null;
  declared: string | null;
  found: string | null;
  countsAgree: boolean;
  warnings: string[];
  nodes: ReviewNodeView[];
  callouts: {id: string; kind: string; text: string}[];
  regions: {id: string; kind: string; label: string | null}[];
  /** Nodes the extractor was least sure of — what review should look at. */
  lowConfidence: string[];
}
