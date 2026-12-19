import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {PapersScreen} from '@/components/papers/PapersScreen';
import {CourseSwitch} from '@/components/shell/CourseSwitcher';
import {requireAction} from '@/lib/auth/current-user';
import {blueprintDuration, papersForCourse} from '@/lib/papers/service';
import {courseChoices, resolveCourse} from '@/lib/structure/courses';
import {structureContext} from '@/lib/structure/context';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('papers')};
}
export const dynamic = 'force-dynamic';

/**
 * Papers (D-126): a course's model papers, PYQs and live exam papers —
 * build (`/f/papers/build`), upload, preview, publish, edit, delete. The Mock
 * test is generated per student and is not listed here; test series have no
 * faculty screen yet (TODO).
 */
export default async function PapersPage({
  searchParams,
}: {
  searchParams: Promise<{course?: string}>;
}) {
  await requireAction('papers.manage');
  const {course: wanted} = await searchParams;

  const courses = await courseChoices();
  const course = resolveCourse(courses, wanted);
  const [papers, context, duration] = course
    ? await Promise.all([
        papersForCourse(course.id),
        structureContext(course.id),
        blueprintDuration(course.id),
      ])
    : [[], null, 150];

  return (
    <CourseSwitch value={course?.id ?? ''}>
      <PapersScreen
        courses={courses.map(({id, label}) => ({id, label}))}
        courseId={course?.id ?? ''}
        context={context}
        defaultDuration={duration}
        papers={papers.map((paper) => ({
          ...paper,
          createdAt: paper.createdAt.toISOString(),
        }))}
      />
    </CourseSwitch>
  );
}
