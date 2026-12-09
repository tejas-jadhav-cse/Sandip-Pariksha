import {PubStatus, VersionStatus} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import {CHAPTER_SLOTS, CONCEPT_SLOTS} from '../content/slots';
import {
  type Blueprint,
  SECTION_CODES,
  type SectionCode,
  chapterBoardMarks,
} from '../engine/blueprint';
import {prisma} from '../prisma';

/**
 * What a student sees of the syllabus (spec §12.2).
 *
 * Everything here is scoped to the signed-in student's own stream and to the
 * ACTIVE version of their standard. That scoping is not a convenience: it is
 * the rule that keeps a Commerce student out of the Science tree, and it is
 * repeated — not trusted from the page — in `lib/content/access.ts` whenever
 * bytes are actually served.
 *
 * Only PUBLISHED content is ever named. A draft a teacher is still working on
 * must not even show up as a greyed-out row, or students will ask for it.
 */

/** A published file a student may open, and what it is. */
export interface StudentFile {
  id: string;
  mime: string;
  title: string;
  allowDownload: boolean;
}

export interface StudentConcept {
  id: string;
  code: string;
  number: string;
  name: string;
  summary: string | null;
  /** Published slot content, by slot. */
  mindMap: StudentFile | null;
  explanation: StudentFile | null;
  extra: StudentFile | null;
  /** The design's status dots; "now" is whichever one is open (D-36). */
  state: 'done' | 'todo';
}

export interface StudentTopic {
  id: string;
  number: string;
  name: string;
  concepts: StudentConcept[];
}

export interface StudentChapter {
  id: string;
  code: string;
  number: number;
  name: string;
  /** Marks this chapter is worth in the board paper, from the blueprint. */
  boardMarks: number;
  /** "Q1 2 · Q2 2 · Q8A 5 (+5 OR)" — only the sections it appears in. */
  sectionBreakdown: {section: SectionCode; marks: number; optional: number}[];
  mindMap: StudentFile | null;
  notes: StudentFile | null;
  practical: StudentFile | null;
  topics: StudentTopic[];
  conceptCount: number;
  doneCount: number;
}

export interface StudentSyllabus {
  versionLabel: string;
  streamName: string;
  standardNumber: number;
  chapters: StudentChapter[];
}

/** A concept counts as done once the student has got most of it right. */
const DONE_ACCURACY = 0.6;

export async function studentSyllabus(user: CurrentUser): Promise<StudentSyllabus | null> {
  const student = user.student;
  if (!student) return null;

  const stream = await prisma.stream.findUnique({
    where: {code: student.streamCode},
    include: {standard: true},
  });
  if (!stream) return null;

  const version = await prisma.syllabusVersion.findFirst({
    where: {standardId: stream.standardId, status: VersionStatus.ACTIVE},
  });
  if (!version) return null;

  const [chapters, blueprintRow, stats] = await Promise.all([
    prisma.chapter.findMany({
      where: {versionId: version.id, streamId: stream.id},
      orderBy: {number: 'asc'},
      include: {
        topics: {
          orderBy: {number: 'asc'},
          include: {concepts: {orderBy: {number: 'asc'}}},
        },
      },
    }),
    prisma.blueprint.findUnique({
      where: {streamId_versionId: {streamId: stream.id, versionId: version.id}},
    }),
    prisma.conceptStat.findMany({where: {userId: user.id}}),
  ]);

  const blueprint = (blueprintRow?.data as unknown as Blueprint | undefined) ?? null;
  const accuracy = new Map(
    stats.map((stat) => [stat.conceptId, stat.attempts > 0 ? stat.correct / stat.attempts : 0]),
  );

  const chapterIds = chapters.map((chapter) => chapter.id);
  const conceptIds = chapters.flatMap((chapter) =>
    chapter.topics.flatMap((topic) => topic.concepts.map((concept) => concept.id)),
  );

  // Published only, and newest version of each slot wins.
  const items = await prisma.contentItem.findMany({
    where: {
      status: PubStatus.PUBLISHED,
      OR: [{chapterId: {in: chapterIds}}, {conceptId: {in: conceptIds}}],
    },
    orderBy: {version: 'desc'},
  });

  const fileIn = (ownerId: string, slot: string): StudentFile | null => {
    const item = items.find(
      (candidate) =>
        (candidate.chapterId === ownerId || candidate.conceptId === ownerId) &&
        candidate.slot === slot,
    );
    return item
      ? {id: item.id, mime: item.mime, title: item.title, allowDownload: item.allowDownload}
      : null;
  };

  const [chapterMindMap, chapterNotes, chapterPractical] = CHAPTER_SLOTS;
  const [conceptMindMap, conceptExplanation, conceptExtra] = CONCEPT_SLOTS;

  return {
    versionLabel: version.label,
    streamName: stream.name,
    standardNumber: stream.standard.number,
    chapters: chapters.map((chapter) => {
      const topics: StudentTopic[] = chapter.topics.map((topic) => ({
        id: topic.id,
        number: topic.number,
        name: topic.name,
        concepts: topic.concepts.map((concept) => ({
          id: concept.id,
          code: concept.code,
          number: concept.number,
          name: concept.name,
          summary: concept.summary,
          mindMap: fileIn(concept.id, conceptMindMap),
          explanation: fileIn(concept.id, conceptExplanation),
          extra: fileIn(concept.id, conceptExtra),
          state: (accuracy.get(concept.id) ?? 0) >= DONE_ACCURACY ? 'done' : 'todo',
        })),
      }));

      const allConcepts = topics.flatMap((topic) => topic.concepts);

      return {
        id: chapter.id,
        code: chapter.code,
        number: chapter.number,
        name: chapter.name,
        boardMarks: blueprint ? chapterBoardMarks(blueprint, chapter.code) : 0,
        sectionBreakdown: breakdownFor(blueprint, chapter.code),
        mindMap: fileIn(chapter.id, chapterMindMap),
        notes: fileIn(chapter.id, chapterNotes),
        practical: fileIn(chapter.id, chapterPractical),
        topics,
        conceptCount: allConcepts.length,
        doneCount: allConcepts.filter((concept) => concept.state === 'done').length,
      };
    }),
  };
}

function breakdownFor(
  blueprint: Blueprint | null,
  chapterCode: string,
): {section: SectionCode; marks: number; optional: number}[] {
  if (!blueprint) return [];
  const row = blueprint.matrix[chapterCode] ?? {};
  // The OR marks belong on this line too (design/StudentChapter.dc.html): a
  // chapter carrying Q8 is worth five marks in the paper and ten on the page a
  // student practises from.
  const extra = blueprint.optionalMatrix[chapterCode] ?? {};
  return SECTION_CODES.map((section) => ({
    section,
    marks: row[section] ?? 0,
    optional: extra[section] ?? 0,
  })).filter((entry) => entry.marks > 0 || entry.optional > 0);
}
