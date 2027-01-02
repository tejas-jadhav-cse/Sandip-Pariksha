import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {redirect} from 'next/navigation';
import {GeneratePaperScreen} from '@/components/papers/GeneratePaperScreen';
import {requireAction} from '@/lib/auth/current-user';
import {generatorCourses} from '@/lib/papers/generate';
import {courseChoices, resolveCourse} from '@/lib/structure/courses';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('generate');
  return {title: t('title')};
}
export const dynamic = 'force-dynamic';

/** A new paper drawn from the question bank (D-171): `?course=…`. */
export default async function GeneratePaperPage({
  searchParams,
}: {
  searchParams: Promise<{course?: string}>;
}) {
  const me = await requireAction('papers.manage');
  const {course: wanted} = await searchParams;
  const choice = resolveCourse(await courseChoices(), wanted);
  const [course] = choice ? await generatorCourses(me.id, choice.id) : [];
  // No blueprint yet: Papers says so, and offers no Generate button.
  if (!course) redirect(choice ? `/f/papers?course=${choice.id}` : '/f/papers');
  return <GeneratePaperScreen key={course.id} course={course} />;
}
