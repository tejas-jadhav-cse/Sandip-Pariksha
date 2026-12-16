/**
 * What the student syllabus screens hand to the client.
 *
 * Mirrors `lib/syllabus/student.ts` with nothing Prisma-shaped in it, so the
 * client bundle never imports the query engine's typings. Type aliases rather
 * than interfaces, for Astryx `Table`'s `Record<string, unknown>` constraint.
 */

export type ConceptView = {
  id: string;
  code: string;
  number: string;
  name: string;
  summary: string | null;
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
  topics: TopicView[];
  conceptCount: number;
  doneCount: number;
};
