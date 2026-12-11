import {prisma} from '../prisma';
import type {StructureContext} from '../../components/structure/ContextBar';
import {subjectForCourse} from './subject';

/**
 * The four names above a screen's content (M10A §2.1).
 *
 * Read in one place so every screen says the same thing: a question bank that
 * calls it "Science" while the roadmap board calls it "12th Science" is two
 * screens disagreeing about where a teacher is.
 */
export async function structureContext(courseId: string): Promise<StructureContext | null> {
  const course = await prisma.stream.findUnique({
    where: {id: courseId},
    select: {
      name: true,
      standard: {select: {number: true, name: true, school: {select: {name: true}}}},
    },
  });
  if (!course) return null;

  const subject = await subjectForCourse(courseId);

  return {
    school: course.standard.school?.name ?? 'School',
    className: course.standard.name ?? `${course.standard.number}th`,
    course: course.name,
    // A course with no subject yet is a real state, and saying so beats a gap.
    subject: subject?.name ?? 'No subject yet',
  };
}
