import {VersionStatus} from '@prisma/client';
import {prisma} from '../prisma';

/**
 * The courses a faculty screen's tabs offer (D-122), named the same way on
 * every screen: "12th Science", not "Science" here and "XII Science" there.
 */
export interface CourseChoice {
  id: string;
  code: string;
  label: string;
  /** The class is live and the course has an active syllabus version. */
  isActive: boolean;
}

export async function courseChoices(): Promise<CourseChoice[]> {
  const courses = await prisma.stream.findMany({
    include: {
      standard: {
        select: {
          number: true,
          name: true,
          isLive: true,
          versions: {where: {status: VersionStatus.ACTIVE}, select: {id: true}},
        },
      },
    },
    orderBy: [
      {standard: {order: 'asc'}},
      {standard: {number: 'asc'}},
      {order: 'asc'},
      {code: 'asc'},
    ],
  });

  return courses.map((course) => ({
    id: course.id,
    code: course.code,
    label: `${course.standard.name || `${course.standard.number}th`} ${course.name}`,
    isActive: course.standard.isLive && course.standard.versions.length > 0,
  }));
}

/**
 * The course a screen shows: the one the URL names, exactly — by id, or by
 * code so `?course=SCI` works — else the first active course, else the first.
 * Never a different course than the URL asked for (D-122).
 */
export function resolveCourse(
  choices: readonly CourseChoice[],
  wanted: string | undefined,
): CourseChoice | null {
  if (wanted) {
    const exact = choices.find((choice) => choice.id === wanted || choice.code === wanted);
    if (exact) return exact;
  }
  return choices.find((choice) => choice.isActive) ?? choices[0] ?? null;
}
