/**
 * BullMQ queue names. Kept in one place so the web app (which enqueues) and
 * the worker (which consumes) can never drift apart.
 */
export const QUEUE = {
  /** Student / syllabus / question / paper spreadsheet imports (spec §13). */
  IMPORT: 'import',
  /** Extract text from uploaded PDFs into ContentItem.extractedText (spec §13.4). */
  PDF_TEXT: 'pdf-text',
  /** Login slips, credential lists, result sheets (spec §13.6). */
  PDF_RENDER: 'pdf-render',
  /** ConceptStat / TypeStat roll-ups after a submission (spec §9.3). */
  ANALYTICS: 'analytics',
  /** Server-side auto-submit at an attempt's deadline (spec §10.2). */
  EXAM_DEADLINE: 'exam-deadline',
  /** Render a roadmap poster and read its structure (M10A §4). */
  ROADMAP_INGEST: 'roadmap-ingest',
} as const;

export type QueueName = (typeof QUEUE)[keyof typeof QUEUE];

export const ALL_QUEUES: readonly QueueName[] = Object.values(QUEUE);
