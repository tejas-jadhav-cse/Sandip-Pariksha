import {VersionStatus} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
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
 * the rule that keeps a Commerce student out of the Science tree.
 *
 * No files: a chapter's study material is its roadmap (D-123).
 */

export interface StudentConcept {
  id: string;
  code: string;
  number: string;
  name: string;
  summary: string | null;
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
    prisma.blueprint.findFirst({
      where: {versionId: version.id, subject: {courseId: stream.id}},
    }),
    prisma.conceptStat.findMany({where: {userId: user.id}}),
  ]);

  const blueprint = (blueprintRow?.data as unknown as Blueprint | undefined) ?? null;
  const accuracy = new Map(
    stats.map((stat) => [stat.conceptId, stat.attempts > 0 ? stat.correct / stat.attempts : 0]),
  );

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
