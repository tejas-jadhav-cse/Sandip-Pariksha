import type {Metadata, Viewport} from 'next';
import {notFound} from 'next/navigation';
import {BackLink} from '@/components/layout/BackLink';
import {getTranslations} from 'next-intl/server';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {getCurrentUser, requireUser} from '@/lib/auth/current-user';
import {prisma} from '@/lib/prisma';
import {READABLE} from '@/lib/roadmaps/readable';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {RoadmapViewer} from '@/components/roadmaps/RoadmapViewer';
import {RoadmapJumpStrip} from '@/components/roadmaps/RoadmapJumpStrip';
import {jumpTargets, roadmapForStudent} from '@/lib/roadmaps/viewer';

/** Where a search result asked the viewer to open, if it did. */
function regionFrom(query: {x?: string; y?: string; w?: string; h?: string}) {
  const numbers = [query.x, query.y, query.w, query.h].map(Number);
  if (numbers.some((value) => !Number.isFinite(value))) return null;
  const [x, y, w, h] = numbers as [number, number, number, number];
  return w > 0 && h > 0 ? {x, y, w, h} : null;
}

/**
 * One roadmap on the whiteboard (M10A §5).
 *
 * Nothing about opening it is recorded. The poster is read the way a poster
 * on a wall is read.
 */
export const dynamic = 'force-dynamic';

/** The roadmap's own name in the tab: "Chapter 3 · …" or "Complete syllabus". */
export async function generateMetadata({
  params,
}: {
  params: Promise<{assetId: string}>;
}): Promise<Metadata> {
  const {assetId} = await params;
  const [user, t, nav] = await Promise.all([
    getCurrentUser(),
    getTranslations('roadmap'),
    getTranslations('nav.student'),
  ]);
  const asset = user?.student
    ? await prisma.roadmapAsset.findFirst({
        where: {id: assetId, ...READABLE},
        select: {chapterId: true},
      })
    : null;
  if (!asset || !user?.student) return {title: nav('roadmap')};
  if (!asset.chapterId) return {title: t('completeSyllabus')};
  const chapter = await prisma.chapter.findFirst({
    where: {id: asset.chapterId, stream: {code: user.student.streamCode}},
    select: {number: true, name: true},
  });
  return {
    title: chapter
      ? `${t('chapterEyebrow', {number: chapter.number})} · ${chapter.name}`
      : nav('roadmap'),
  };
}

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

export default async function RoadmapPage({
  params,
  searchParams,
}: {
  params: Promise<{assetId: string}>;
  searchParams: Promise<{x?: string; y?: string; w?: string; h?: string}>;
}) {
  const {assetId} = await params;
  const where = await searchParams;
  const user = await requireUser(`/s/roadmap/${assetId}`);
  const t = await getTranslations('roadmap');
  const back = await getTranslations('back');

  const student = user.student;
  if (!student || !student.standardIsLive) {
    return (
      <ComingSoon
        title={(await getTranslations('nav.student'))('roadmap')}
        standardNumber={student?.standardNumber ?? 11}
      />
    );
  }

  const roadmap = await roadmapForStudent(student.streamCode, assetId);
  if (!roadmap) notFound();

  const targets = await jumpTargets(student.streamCode);

  /*
   * An Astryx Layout with no pinned header (D-137). This is a full-window
   * tool: the back link, chapter strip and title scroll with the page, as
   * they did before, so on a phone the map gets the screen instead of sitting
   * under about 290px of fixed header. On a desktop the viewer sizes itself
   * to the window less 140px (RoadmapViewer.module.css), and the 12px edges
   * and the title block above it fit inside that.
   */
  return (
    <Layout
      height="fill"
      content={
        <LayoutContent padding={3}>
          <VStack gap={3}>
            <VStack gap={2}>
              <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                <BackLink href="/s/roadmap" label={back('syllabusAndRoadmaps')} />
                <RoadmapJumpStrip targets={targets} currentChapter={roadmap.chapterNumber} />
              </HStack>

              <HStack gap={3} vAlign="center" wrap="wrap">
                <StackItem size="fill">
                  <Heading level={1}>{roadmap.title}</Heading>
                </StackItem>
                {roadmap.chapterCode ? (
                  // The roadmap is for reading; the chapter page is where the
                  // quick tests are (D-85). Neither is a dead end.
                  <Button
                    href={`/s/syllabus/${roadmap.chapterCode}`}
                    variant="primary"
                    label={t('practiseChapter')}
                  />
                ) : null}
              </HStack>
            </VStack>

            <RoadmapViewer roadmap={roadmap} lookAt={regionFrom(where)} />
          </VStack>
        </LayoutContent>
      }
    />
  );
}
