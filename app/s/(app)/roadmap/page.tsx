import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {Section} from '@astryxdesign/core/Section';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Map as MapIcon} from 'lucide-react';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {type RoadmapPreviewCard, roadmapPreviewsForCourse} from '@/lib/roadmaps/viewer';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {RoadmapThumbnail} from '@/components/roadmaps/RoadmapThumbnail';

/**
 * Syllabus & roadmaps (M10A §5, the menu's own name for it): the
 * complete-syllabus map, then every chapter of the student's course in
 * syllabus order.
 *
 * A chapter with a roadmap is its picture, and the card opens the roadmap;
 * "Topics and practice" inside it opens the chapter page. A chapter with no
 * roadmap yet is a plain card that opens the chapter page — before, such a
 * chapter's topics and concepts could only be reached through search.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return {title: (await getTranslations('nav.student'))('roadmap')};
}

/**
 * To a screen reader the cards are a list ("list, 7 items"), as the old
 * <ul> was. Astryx Grid has no `as`; it passes attributes through.
 */
const LIST = {role: 'list'} as const;
const LIST_ITEM = {role: 'listitem'} as const;

interface ChapterCard {
  code: string;
  number: number;
  name: string;
  boardMarks: number | null;
  roadmap: RoadmapPreviewCard | null;
}

export default async function RoadmapIndex() {
  const user = await requireUser('/s/roadmap');
  const t = await getTranslations('roadmap');
  const nav = await getTranslations('nav.student');

  // Std 11 is built and seeded but not launched, so every content area says
  // so (spec §1, §2.5) — and this is now where /s/syllabus sends everybody.
  const student = user.student;
  if (!student || !student.standardIsLive) {
    return <ComingSoon title={nav('roadmap')} standardNumber={student?.standardNumber ?? 11} />;
  }

  const [roadmaps, context] = await Promise.all([
    roadmapPreviewsForCourse(student.streamCode),
    studentContext(user),
  ]);
  const complete = roadmaps.filter((roadmap) => roadmap.chapterNumber === null);
  const byChapter = new Map(
    roadmaps.flatMap((roadmap) => (roadmap.chapterCode ? [[roadmap.chapterCode, roadmap]] : [])),
  );

  // Every chapter of the course, its roadmap where there is one. A roadmap
  // whose chapter is not in the live syllabus still shows, after them.
  const chapters: ChapterCard[] = (context?.chapters ?? []).map((chapter) => ({
    code: chapter.code,
    number: chapter.number,
    name: chapter.name,
    boardMarks: byChapter.get(chapter.code)?.boardMarks ?? chapter.boardMarks,
    roadmap: byChapter.get(chapter.code) ?? null,
  }));
  const known = new Set(chapters.map((chapter) => chapter.code));
  for (const roadmap of roadmaps) {
    if (roadmap.chapterCode && roadmap.chapterNumber !== null && !known.has(roadmap.chapterCode)) {
      chapters.push({
        code: roadmap.chapterCode,
        number: roadmap.chapterNumber,
        name: titleOnly(roadmap),
        boardMarks: roadmap.boardMarks,
        roadmap,
      });
    }
  }

  return (
    <PageFrame title={nav('roadmap')} subtitle={t('subtitle')} width="wide">
      {complete.length === 0 && chapters.length === 0 ? (
        <EmptyState
          icon={<MapIcon size={32} aria-hidden="true" />}
          title={t('noneTitle')}
          description={t('noneBody')}
        />
      ) : (
        <>
          {complete.length > 0 ? (
            <PageSection title={t('sectionComplete')}>
              <Grid {...LIST} columns={{minWidth: 300, max: 4}} gap={4}>
                {complete.map((roadmap) => (
                  <StackItem key={roadmap.id} {...LIST_ITEM}>
                    <ClickableCard
                      href={`/s/roadmap/${roadmap.id}`}
                      label={roadmap.title}
                      padding={0}
                      height="100%"
                    >
                      {/* The opening view of the map itself (fit to width, from the top). */}
                      <RoadmapThumbnail src={roadmap.previewUrl} posterWidth={roadmap.width} />
                      <Section variant="transparent" padding={4}>
                        <VStack gap={1}>
                          <HStack gap={2} hAlign="end" vAlign="center">
                            {roadmap.boardMarks !== null ? (
                              <Badge
                                label={t('paperMarks', {marks: roadmap.boardMarks})}
                                variant="info"
                              />
                            ) : null}
                          </HStack>
                          <Heading level={3}>{roadmap.title}</Heading>
                          <Text type="supporting" color="secondary">
                            {t('branches', {count: roadmap.concepts})}
                          </Text>
                        </VStack>
                      </Section>
                    </ClickableCard>
                  </StackItem>
                ))}
              </Grid>
            </PageSection>
          ) : null}

          {chapters.length > 0 ? (
            <PageSection title={t('sectionChapters')}>
              <Grid {...LIST} columns={{minWidth: 300, max: 4}} gap={4}>
                {chapters.map((chapter) => (
                  <StackItem key={chapter.code} {...LIST_ITEM}>
                    <ChapterCardView chapter={chapter} t={t} />
                  </StackItem>
                ))}
              </Grid>
            </PageSection>
          ) : null}
        </>
      )}
    </PageFrame>
  );
}

type Translate = Awaited<ReturnType<typeof getTranslations<'roadmap'>>>;

function ChapterCardView({chapter, t}: {chapter: ChapterCard; t: Translate}) {
  const chapterHref = `/s/syllabus/${encodeURIComponent(chapter.code)}`;
  const {roadmap} = chapter;

  const text = (
    <VStack gap={1}>
      <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
        <StackItem size="fill">
          <Text type="supporting" color="secondary" weight="semibold">
            {t('chapterEyebrow', {number: chapter.number})}
          </Text>
        </StackItem>
        {chapter.boardMarks !== null ? (
          <Badge label={t('chapterMarks', {marks: chapter.boardMarks})} variant="neutral" />
        ) : null}
      </HStack>
      <Heading level={3}>{chapter.name}</Heading>
      <Text type="supporting" color="secondary">
        {roadmap ? t('branches', {count: roadmap.concepts}) : t('noRoadmapYet')}
      </Text>
    </VStack>
  );

  if (!roadmap) {
    return (
      <ClickableCard href={chapterHref} label={chapter.name} padding={4} height="100%">
        {text}
      </ClickableCard>
    );
  }

  return (
    <ClickableCard href={`/s/roadmap/${roadmap.id}`} label={chapter.name} padding={0} height="100%">
      {/* The opening view of the map itself (fit to width, from the top). */}
      <RoadmapThumbnail src={roadmap.previewUrl} posterWidth={roadmap.width} />
      <Section variant="transparent" padding={4}>
        <VStack gap={3}>
          {text}
          {/* Its own link inside the card: the chapter's topic tree, concepts
              and practice. */}
          <HStack>
            <Button
              href={chapterHref}
              variant="secondary"
              size="sm"
              label={t('topicsAndPractice')}
            />
          </HStack>
        </VStack>
      </Section>
    </ClickableCard>
  );
}

/** The roadmap's heading without the "Chapter 3 · " its eyebrow already says. */
function titleOnly(roadmap: RoadmapPreviewCard): string {
  const [, rest] = roadmap.title.split(' · ');
  return roadmap.chapterNumber === null ? roadmap.title : (rest ?? roadmap.title);
}
