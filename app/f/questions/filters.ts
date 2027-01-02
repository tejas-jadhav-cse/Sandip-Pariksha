import {Difficulty, QSource, QType, VersionStatus} from '@prisma/client';
import {prisma} from '@/lib/prisma';
import type {QuestionFilters} from '@/lib/questions/service';
import {asEnum, searchTerm, statusFilter} from '@/lib/questions/query';
import {courseChoices, resolveCourse} from '@/lib/structure/courses';
import {subjectForCourse} from '@/lib/structure/subject';

/**
 * The question bank's URL, resolved against the database (spec §12.3).
 *
 * Shared by the page and by "select all N matching": the bulk action is
 * handed the same address the teacher is looking at and works out the same
 * set of questions from it, so it can never act on more — or other — rows
 * than the screen said.
 */

export interface QuestionSearch {
  course?: string;
  /** The old name for `course`, so a link someone saved still opens. */
  stream?: string;
  chapter?: string;
  concept?: string;
  type?: string;
  difficulty?: string;
  source?: string;
  status?: string;
  used?: string;
  q?: string;
  page?: string;
  import?: string;
  open?: string;
}

export async function resolveQuestionSearch(query: QuestionSearch) {
  // The course tabs (D-122): by id, which is what the tabs write, or by code,
  // which is what a person can type — `/f/questions?course=SCI` works too.
  const courses = await courseChoices();
  const streamId = resolveCourse(courses, query.course ?? query.stream)?.id ?? '';

  // The bank belongs to a **subject**, not to a course (M10A §2.1). Until
  // the context bar lets a teacher pick one, it is the course's first
  // subject, and the screen says which that is.
  const subject = streamId ? await subjectForCourse(streamId) : null;

  const chapters = subject
    ? await prisma.chapter.findMany({
        where: {subjectId: subject.id, version: {status: VersionStatus.ACTIVE}},
        orderBy: {number: 'asc'},
        select: {id: true, streamId: true, code: true, number: true, name: true},
      })
    : [];
  const chapterId = chapters.find((chapter) => chapter.id === query.chapter)?.id;

  const concepts = subject
    ? await prisma.concept.findMany({
        where: {
          version: {status: VersionStatus.ACTIVE},
          topic: {chapter: {subjectId: subject.id}},
        },
        orderBy: [{number: 'asc'}],
        select: {
          id: true,
          code: true,
          number: true,
          name: true,
          topic: {select: {chapterId: true}},
        },
      })
    : [];
  const conceptId = concepts.find((concept) => concept.id === query.concept)?.id;

  /** The subject alone: what "waiting for approval (N)" counts within. */
  const scope: QuestionFilters = {streamId: streamId || undefined, subjectId: subject?.id};

  const filters: QuestionFilters = {
    ...scope,
    chapterId,
    conceptId,
    type: asEnum(QType, query.type),
    difficulty: asEnum(Difficulty, query.difficulty),
    source: asEnum(QSource, query.source),
    ...statusFilter(query.status),
    used: query.used === 'yes' ? true : query.used === 'no' ? false : undefined,
    search: searchTerm(query.q),
  };

  return {courses, streamId, subject, chapters, concepts, chapterId, conceptId, scope, filters};
}
