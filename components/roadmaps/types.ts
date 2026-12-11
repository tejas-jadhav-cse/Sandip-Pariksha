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

/* --- Student (§7.1) ------------------------------------------------------ */

/** The absence of a status is "not started"; there is no code for it. */
export type NodeStatusCode = 'DONE' | 'LEARNING' | 'SKIPPED';

export interface TotalsView {
  leaves: number;
  done: number;
  learning: number;
  skipped: number;
  percent: number;
}

export interface MapNodeView {
  key: string;
  parentKey: string | null;
  level: 'CHAPTER' | 'SECTION' | 'GROUP' | 'LEAF';
  label: string;
  sectionCode: string | null;
  summary: string | null;
  body: string[];
  chapterNumber: number | null;
  totals: TotalsView;
  /** Where the native map draws it, and the label already wrapped. */
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  lines: string[];
}

export interface MapEdgeView {
  from: string;
  to: string;
  path: string;
}

export interface ChapterStripView {
  key: string;
  number: number;
  name: string;
  boardMarks: number;
  totals: TotalsView;
  hasPoster: boolean;
}

export interface RoadmapScreenView {
  streamName: string;
  documentId: string;
  revision: number;
  title: string;
  /** The poster's own coordinate space, for the "Original poster" viewer. */
  posterWidth: number;
  posterHeight: number;
  creditsText: string | null;
  overall: TotalsView;
  /** In reading order, which is also the order Prev/Next walks. */
  nodes: MapNodeView[];
  edges: MapEdgeView[];
  mapWidth: number;
  mapHeight: number;
  spineX: number;
  chapters: ChapterStripView[];
  statuses: Record<string, NodeStatusCode>;
  teacherFiles: {number: number; name: string; items: {id: string; title: string}[]}[];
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

/* --- Chapter roadmaps (§7.2, §7.3) --------------------------------------- */

export interface BoxView {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ChapterCardView {
  number: number;
  name: string;
  boardMarks: number;
  documentId: string | null;
  counts: {branches?: number; topics?: number; subNodes?: number} | null;
  creditsText: string | null;
  totals: TotalsView;
  continueKey: string | null;
  firstUnfinishedKey: string | null;
}

export interface ChaptersScreenView {
  streamName: string;
  overall: TotalsView;
  hasCompleteMap: boolean;
  chapters: ChapterCardView[];
  plan: {
    number: number;
    name: string;
    boardMarks: number;
    percent: number;
    startKey: string | null;
    startLabel: string | null;
  } | null;
}

export interface ChapterNodeItem {
  key: string;
  parentKey: string | null;
  level: 'SECTION' | 'TOPIC' | 'SUBNODE';
  label: string;
  sectionCode: string | null;
  summary: string | null;
  body: string[];
  box: BoxView;
  /** Null when the card would have covered the credits (R-1). */
  hotspot: BoxView | null;
  totals: TotalsView;
}

export interface CalloutView {
  id: string;
  kind: string;
  text: string;
  box: BoxView;
  nodeKey: string | null;
}

export interface RegionView {
  id: string;
  kind: string;
  label: string | null;
  box: BoxView;
}

export interface ChapterScreenView {
  chapterNumber: number;
  chapterName: string;
  chapterCode: string;
  boardMarks: number;
  documentId: string;
  title: string;
  width: number;
  height: number;
  creditsText: string | null;
  counts: {branches?: number; topics?: number; subNodes?: number} | null;
  nodes: ChapterNodeItem[];
  callouts: CalloutView[];
  regions: RegionView[];
  statuses: Record<string, NodeStatusCode>;
  totals: TotalsView;
}
