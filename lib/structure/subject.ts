import {prisma} from '../prisma';

/**
 * Finding a course's subject (M10A §2.1).
 *
 * Chapters, blueprints and roadmaps hang off a **Subject**, not off the
 * course, so that a course can one day teach more than Information
 * Technology and each subject keeps its own paper shape. Today every course
 * has exactly one subject, and most of the app still knows only the course —
 * so this is the one place that bridges the two.
 *
 * It is a lookup rather than a cached id on the course: a subject can be
 * added, renamed or archived from `/f/structure` at any time, and a stale id
 * would quietly point practice at the wrong syllabus.
 */

/** The course's first live subject, or null when it has none yet. */
export async function subjectForCourse(
  courseId: string,
): Promise<{id: string; name: string} | null> {
  return prisma.subject.findFirst({
    where: {courseId, archived: false},
    orderBy: [{order: 'asc'}, {createdAt: 'asc'}],
    select: {id: true, name: true},
  });
}

/**
 * The board-paper blueprint for a course's subject in a syllabus version.
 *
 * Returns null when the subject has no blueprint, which is a real state: a
 * subject can have roadmaps and practice of its own questions without a
 * board paper behind it (§2.1).
 */
export async function blueprintForCourse(
  courseId: string,
  versionId: string,
): Promise<{id: string; subjectId: string; data: unknown} | null> {
  return prisma.blueprint.findFirst({
    where: {versionId, subject: {courseId}},
    select: {id: true, subjectId: true, data: true},
  });
}
