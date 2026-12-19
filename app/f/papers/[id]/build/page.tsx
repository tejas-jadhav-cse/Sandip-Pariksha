import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {notFound, redirect} from 'next/navigation';
import {BuilderUnavailable, PaperBuilderScreen} from '@/components/papers/PaperBuilderScreen';
import {requireAction} from '@/lib/auth/current-user';
import {paperBuilderView} from '@/lib/papers/build';
import {PaperError} from '@/lib/papers/errors';
import {prisma} from '@/lib/prisma';
import {courseChoices} from '@/lib/structure/courses';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('paperBuilder')};
}
export const dynamic = 'force-dynamic';

/**
 * A built paper in the paper builder: editable while it is a Draft nobody has
 * sat, read-only (with Duplicate to edit) after. An uploaded paper has its
 * preview page instead.
 */
export default async function PaperBuilderPage({params}: {params: Promise<{id: string}>}) {
  const me = await requireAction('papers.manage');
  const {id} = await params;

  let view: Awaited<ReturnType<typeof paperBuilderView>>;
  try {
    view = await paperBuilderView(me.id, id);
  } catch (error) {
    if (!(error instanceof PaperError)) throw error;
    const paper = await prisma.paper.findUnique({where: {id}, select: {streamId: true}});
    if (!paper) notFound();
    return <BuilderUnavailable courseId={paper.streamId} code={error.code} />;
  }
  if (!view) notFound();
  if (view === 'notBuilt') redirect(`/f/papers/${id}`);

  const courses = await courseChoices();
  const label = courses.find((course) => course.id === view.courseId)?.label ?? '';
  return <PaperBuilderScreen view={view} courseLabel={label} />;
}
