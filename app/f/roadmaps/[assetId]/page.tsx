import type {Metadata, Viewport} from 'next';
import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Heading} from '@astryxdesign/core/Heading';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {requireAction} from '@/lib/auth/current-user';
import {BackLink} from '@/components/layout/BackLink';
import {prisma} from '@/lib/prisma';
import {RoadmapViewer} from '@/components/roadmaps/RoadmapViewer';
import {roadmapForFaculty} from '@/lib/roadmaps/viewer';

/**
 * A teacher looking at a roadmap before the class does (M10A §7).
 *
 * The same viewer a student gets, deliberately: "preview" that shows
 * something else is not a preview. The only difference is the banner saying
 * so, and that a teacher may open any subject's.
 */
export const dynamic = 'force-dynamic';

/**
 * No page zoom on a roadmap page (M10A polish, D-107).
 *
 * The pinch gesture here zooms the poster, so the browser must not also
 * zoom the window around it. iOS ignores `userScalable`, which is why the
 * viewer also calls `preventDefault` on Safari's gesture events — this
 * covers Android and desktop Chrome, those cover the rest.
 *
 * Only this route segment. Page zoom is an accessibility feature and every
 * other screen in the app keeps it.
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('roadmapPreview')};
}

export default async function RoadmapPreview({params}: {params: Promise<{assetId: string}>}) {
  const {assetId} = await params;
  await requireAction('roadmaps.manage');
  const t = await getTranslations('roadmapBoard');
  const back = await getTranslations('back');

  const roadmap = await roadmapForFaculty(assetId);
  if (!roadmap) notFound();
  // Back to this roadmap's own course on the board, not whichever opens first.
  const asset = await prisma.roadmapAsset.findUnique({
    where: {id: assetId},
    select: {subjectId: true},
  });
  const subject = asset
    ? await prisma.subject.findUnique({where: {id: asset.subjectId}, select: {courseId: true}})
    : null;
  const backHref = subject ? `/f/roadmaps?course=${subject.courseId}` : '/f/roadmaps';

  /*
   * As the student's viewer page (D-137): an Astryx Layout with no pinned
   * header, so the back link and title scroll with the page and the poster
   * gets the window. The badge is the one difference a teacher sees.
   */
  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={3}>
          <VStack gap={3}>
            <VStack gap={2}>
              <BackLink href={backHref} label={back('allRoadmaps')} />
              <HStack gap={3} vAlign="center" wrap="wrap">
                <Heading level={1}>{roadmap.title}</Heading>
                <Badge label={t('previewBadge')} variant="info" />
              </HStack>
            </VStack>

            <RoadmapViewer roadmap={roadmap} />
          </VStack>
        </LayoutContent>
      }
    />
  );
}
