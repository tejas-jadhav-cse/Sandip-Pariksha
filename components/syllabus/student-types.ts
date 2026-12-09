/**
 * What the student syllabus screens hand to the client.
 *
 * Mirrors `lib/syllabus/student.ts` with nothing Prisma-shaped in it, so the
 * client bundle never imports the query engine's typings. Type aliases rather
 * than interfaces, for Astryx `Table`'s `Record<string, unknown>` constraint.
 */

export type FileView = {
  id: string;
  mime: string;
  title: string;
  allowDownload: boolean;
};

export type ConceptView = {
  id: string;
  code: string;
  number: string;
  name: string;
  summary: string | null;
  mindMap: FileView | null;
  explanation: FileView | null;
  extra: FileView | null;
  state: 'done' | 'todo';
};

export type TopicView = {
  id: string;
  number: string;
  name: string;
  concepts: ConceptView[];
};

export type ChapterView = {
  id: string;
  code: string;
  number: number;
  name: string;
  boardMarks: number;
  sectionBreakdown: {section: string; marks: number; optional: number}[];
  mindMap: FileView | null;
  notes: FileView | null;
  practical: FileView | null;
  topics: TopicView[];
  conceptCount: number;
  doneCount: number;
};

/** A chapter card on the syllabus index. */
export type ChapterCardView = {
  code: string;
  number: number;
  name: string;
  boardMarks: number;
  conceptCount: number;
  doneCount: number;
  /** Published slots a student can actually open, out of all of them. */
  contentReady: number;
  contentTotal: number;
};
