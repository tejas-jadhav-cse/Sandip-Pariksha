import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {PapersScreen} from '@/components/papers/PapersScreen';
import {CourseSwitch} from '@/components/shell/CourseSwitcher';
import {requireAction} from '@/lib/auth/current-user';
import {generatorCourses} from '@/lib/papers/generate';
import {papersForCourse} from '@/lib/papers/service';
import {courseChoices, resolveCourse} from '@/lib/structure/courses';
import {structureContext} from '@/lib/structure/context';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('papers')};
}
export const dynamic = 'force-dynamic';

/**
 * Papers (D-126): a course's shared papers, generated from its question bank
 * (`/f/papers/generate`, D-171) — preview, publish, rename, delete. The Mock
 * test is generated per student and is not listed here.
 */
export default async function PapersPage({
  searchParams,
}: {
  searchParams: Promise<{course?: string}>;
}) {
  const me = await requireAction('papers.manage');
  const {course: wanted} = await searchParams;

  const courses = await courseChoices();
  const course = resolveCourse(courses, wanted);
  const [papers, context, generators] = course
    ? await Promise.all([
        papersForCourse(course.id),
        structureContext(course.id),
        generatorCourses(me.id, course.id),
      ])
    : [[], null, []];

  return (
    <CourseSwitch value={course?.id ?? ''}>
      <PapersScreen
        courses={courses.map(({id, label}) => ({id, label}))}
        courseId={course?.id ?? ''}
        context={context}
        canGenerate={generators.length > 0}
        papers={papers.map((paper) => ({...paper, createdAt: paper.createdAt.toISOString()}))}
      />
    </CourseSwitch>
  );
}
