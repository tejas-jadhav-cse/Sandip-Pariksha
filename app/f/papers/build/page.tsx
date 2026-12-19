import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {notFound, redirect} from 'next/navigation';
import {PaperBuilderScreen, BuilderUnavailable} from '@/components/papers/PaperBuilderScreen';
import {requireAction} from '@/lib/auth/current-user';
import {newBuilderView} from '@/lib/papers/build';
import {isBuilderKind} from '@/lib/papers/builder';
import {PaperError} from '@/lib/papers/errors';
import {courseChoices, resolveCourse} from '@/lib/structure/courses';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('paperBuilder')};
}
export const dynamic = 'force-dynamic';

/**
 * A new paper in the paper builder (spec §12.3): `?course=…&kind=MODEL|LIVE`.
 * Nothing is stored until the first Save, which moves to `/f/papers/<id>/build`.
 */
export default async function NewPaperBuilderPage({
  searchParams,
}: {
  searchParams: Promise<{course?: string; kind?: string}>;
}) {
  const me = await requireAction('papers.manage');
  const {course: wanted, kind} = await searchParams;

  const courses = await courseChoices();
  const course = resolveCourse(courses, wanted);
  if (!course) notFound();
  if (!isBuilderKind(kind)) redirect(`/f/papers?course=${course.id}`);

  try {
    const view = await newBuilderView(me.id, course.id, kind);
    return <PaperBuilderScreen view={view} courseLabel={course.label} />;
  } catch (error) {
    if (error instanceof PaperError) {
      return <BuilderUnavailable courseId={course.id} code={error.code} />;
    }
    throw error;
  }
}
