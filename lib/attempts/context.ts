import {Prisma, PubStatus, VersionStatus} from '@prisma/client';
import {readPacked} from './packed';
import type {CurrentUser} from '../auth/current-user';
import type {Blueprint} from '../engine/blueprint';
import type {BankQuestion} from '../engine/paper';
import {prisma} from '../prisma';
import {subjectForCourse} from '../structure/subject';

/**
 * The one scoping decision every practice path makes: which syllabus, which
 * stream, which blueprint.
 *
 * It is repeated here rather than passed down from a page, for the same reason
 * the question-image route repeats it: a Commerce student must not be able to
 * reach a Science question by posting a concept id, and a page prop is not a
 * check. Everything downstream — the bank, the generators, the answer path —
 * works inside what this returns.
 */

export interface PracticeChapter {
  id: string;
  code: string;
  number: number;
  name: string;
  /** Marks this chapter carries in the board paper, from the blueprint. */
  boardMarks: number;
}

export interface StudentContext {
  userId: string;
  streamId: string;
  streamCode: string;
  streamName: string;
  /**
   * The subject everything below is scoped to (M10A §2.1).
   *
   * A course may hold more than one subject, and chapters, questions and
   * papers all belong to a subject rather than to the course. Filtering by
   * the course alone would hand a student the chapters of every subject in
   * it — so this, not `streamId`, is what scopes content.
   */
  subjectId: string;
  subjectName: string;
  versionId: string;
  standardIsLive: boolean;
  blueprint: Blueprint;
  chapters: PracticeChapter[];
}

export async function studentContext(user: CurrentUser): Promise<StudentContext | null> {
  const student = user.student;
  if (!student) return null;
  return studentContextFor(user.id, student.streamCode, student.standardIsLive);
}

/**
 * The same context for a student who is not the one signed in.
 *
 * A teacher reading `/f/students/<id>` has to see exactly what that student
 * sees, and the way to guarantee that is to run the same code rather than a
 * second copy of it that drifts. It takes ids, not a fabricated
 * `CurrentUser` — a half-built user object is how a permission check
 * eventually gets made against the wrong person.
 */
export async function studentContextFor(
  userId: string,
  streamCode: string,
  standardIsLive: boolean,
): Promise<StudentContext | null> {
  const stream = await prisma.stream.findUnique({
    where: {code: streamCode},
    select: {id: true, code: true, name: true, standardId: true},
  });
  if (!stream) return null;

  const version = await prisma.syllabusVersion.findFirst({
    where: {standardId: stream.standardId, status: VersionStatus.ACTIVE},
    select: {id: true},
  });
  if (!version) return null;

  // Until a student can pick a subject, it is the course's first one.
  const subject = await subjectForCourse(stream.id);
  if (!subject) return null;

  const [blueprintRow, chapters] = await Promise.all([
    prisma.blueprint.findFirst({
      where: {versionId: version.id, subjectId: subject.id},
    }),
    prisma.chapter.findMany({
      where: {versionId: version.id, subjectId: subject.id},
      orderBy: {number: 'asc'},
      select: {id: true, code: true, number: true, name: true},
    }),
  ]);

  const blueprint = blueprintRow ? (blueprintRow.data as unknown as Blueprint) : null;
  if (!blueprint) return null;

  return {
    userId,
    streamId: stream.id,
    streamCode: stream.code,
    streamName: stream.name,
    subjectId: subject.id,
    subjectName: subject.name,
    versionId: version.id,
    standardIsLive,
    blueprint,
    chapters: chapters.map((chapter) => ({
      ...chapter,
      boardMarks: Object.values(blueprint.matrix[chapter.code] ?? {}).reduce(
        (total, marks) => total + marks,
        0,
      ),
    })),
  };
}

/**
 * Every question this student could be asked, with how often they have met it.
 *
 * One query for the bank and one for the history, rather than a count per
 * question: a full mock asks about forty cells and a student two months in has
 * a few hundred responses, which is one `groupBy` and not forty round trips.
 *
 * Only PUBLISHED questions in the ACTIVE version of the student's own stream
 * ever come back, which is the rule that makes everything downstream safe to
 * address by id.
 */
export async function loadBank(
  context: StudentContext,
  filter: {conceptIds?: readonly string[]; chapterCodes?: readonly string[]} = {},
): Promise<BankQuestion[]> {
  const chapterIds = filter.chapterCodes
    ? context.chapters
        .filter((chapter) => filter.chapterCodes!.includes(chapter.code))
        .map((chapter) => chapter.id)
    : undefined;

  const [questions, seen] = await Promise.all([
    prisma.question.findMany({
      where: {
        status: PubStatus.PUBLISHED,
        // A paper-only question is never drawn into a generated paper (D-126).
        inPractice: true,
        ...(filter.conceptIds ? {conceptId: {in: [...filter.conceptIds]}} : {}),
        concept: {
          versionId: context.versionId,
          topic: {
            chapter: {
              subjectId: context.subjectId,
              ...(chapterIds ? {id: {in: chapterIds}} : {}),
            },
          },
        },
      },
      select: {
        id: true,
        type: true,
        codeLanguage: true,
        marks: true,
        difficulty: true,
        conceptId: true,
        concept: {select: {topic: {select: {chapter: {select: {code: true}}}}}},
      },
    }),
    prisma.response.groupBy({
      by: ['questionId'],
      where: {attempt: {userId: context.userId}},
      _count: {questionId: true},
    }),
  ]);

  const seenCounts = new Map(seen.map((row) => [row.questionId, row._count.questionId]));
  // Answers packed into finished attempts count as seen too (v2 §7).
  const packedAttempts = await prisma.attempt.findMany({
    where: {userId: context.userId, answers: {not: Prisma.DbNull}},
    select: {answers: true},
  });
  for (const attempt of packedAttempts) {
    for (const answer of readPacked(attempt.answers) ?? []) {
      seenCounts.set(answer.q, (seenCounts.get(answer.q) ?? 0) + 1);
    }
  }

  return questions.map((question) => ({
    id: question.id,
    chapterCode: question.concept.topic.chapter.code,
    conceptId: question.conceptId,
    type: question.type,
    codeLanguage: question.codeLanguage,
    marks: question.marks,
    difficulty: question.difficulty,
    seenCount: seenCounts.get(question.id) ?? 0,
  }));
}
