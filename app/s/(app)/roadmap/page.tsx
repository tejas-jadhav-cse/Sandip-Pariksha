import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {Text} from '@astryxdesign/core/Text';
import {Map as MapIcon} from 'lucide-react';
import {requireUser} from '@/lib/auth/current-user';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {type RoadmapPreviewCard, roadmapPreviewsForCourse} from '@/lib/roadmaps/viewer';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {RoadmapThumbnail} from '@/components/roadmaps/RoadmapThumbnail';
import {Grid} from '@astryxdesign/core/Grid';
import {Section} from '@astryxdesign/core/Section';

/**
 * Every roadmap a student can open (M10A §5).
 *
 * The complete-syllabus map first, then the chapters in syllabus order — the
 * shape of the subject, not the order they happened to be uploaded in.
 */
export const dynamic = 'force-dynamic';

/**
 * The card's heading, without the 'Chapter 3 · ' the eyebrow already says.
 *
 * Saying it twice on one card is the sort of thing nobody notices writing
 * and everybody notices reading.
 */
function titleOnly(roadmap: RoadmapPreviewCard): string {
  const [, rest] = roadmap.title.split(' · ');
  return roadmap.chapterNumber === null ? roadmap.title : (rest ?? roadmap.title);
}

export default async function RoadmapIndex() {
  const user = await requireUser('/s/roadmap');
  const t = await getTranslations('roadmap');

  // Std 11 is built and seeded but not launched, so every content area says
  // so (spec §1, §2.5) — and this is now where /s/syllabus sends everybody.
  const student = user.student;
  if (!student || !student.standardIsLive) {
    return (
      <ComingSoon
        title={(await getTranslations('nav.student'))('roadmap')}
        standardNumber={student?.standardNumber ?? 11}
      />
    );
  }

  const roadmaps = await roadmapPreviewsForCourse(student.streamCode);
  const complete = roadmaps.filter((roadmap) => roadmap.chapterNumber === null);
  const chapters = roadmaps.filter((roadmap) => roadmap.chapterNumber !== null);

  return (
    <PageFrame title={t('title')} subtitle={t('subtitle')} width="wide">
      {roadmaps.length === 0 ? (
        <EmptyState
          icon={<MapIcon size={32} aria-hidden="true" />}
          title={t('noneTitle')}
          description={t('noneBody')}
        />
      ) : (
        <>
          {complete.length > 0 ? (
            <RoadmapSection title={t('sectionComplete')} roadmaps={complete} t={t} />
          ) : null}
          {chapters.length > 0 ? (
            <RoadmapSection title={t('sectionChapters')} roadmaps={chapters} t={t} />
          ) : null}
        </>
      )}
    </PageFrame>
  );
}

/**
 * To a screen reader the cards are a list ("list, 7 items"), as the old
 * <ul> was. Astryx Grid has no `as`; it passes attributes through.
 */
const LIST = {role: 'list'} as const;
const LIST_ITEM = {role: 'listitem'} as const;

type Translate = Awaited<ReturnType<typeof getTranslations<'roadmap'>>>;

/** One group of cards, the library template's heading-over-grid section. */
function RoadmapSection({
  title,
  roadmaps,
  t,
}: {
  title: string;
  roadmaps: RoadmapPreviewCard[];
  t: Translate;
}) {
  return (
    <PageSection title={title}>
      <Grid {...LIST} columns={{minWidth: 300, max: 4}} gap={4}>
        {roadmaps.map((roadmap) => (
          <StackItem key={roadmap.id} {...LIST_ITEM}>
            <ClickableCard href={`/s/roadmap/${roadmap.id}`} label={titleOnly(roadmap)} padding={0}>
              {/* The opening view of the map itself (fit to width, from the top). */}
              <RoadmapThumbnail src={roadmap.previewUrl} posterWidth={roadmap.width} />
              <Section variant="transparent" padding={4}>
                <VStack gap={1}>
                  <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                    {/* Only a chapter gets an eyebrow: the complete map's
                        would repeat the title word for word underneath. */}
                    <StackItem size="fill">
                      {roadmap.chapterNumber === null ? null : (
                        <Text type="supporting" color="secondary" weight="semibold">
                          {t('chapterEyebrow', {number: roadmap.chapterNumber})}
                        </Text>
                      )}
                    </StackItem>
                    {roadmap.boardMarks !== null ? (
                      <Badge
                        label={
                          roadmap.chapterNumber === null
                            ? t('paperMarks', {marks: roadmap.boardMarks})
                            : t('chapterMarks', {marks: roadmap.boardMarks})
                        }
                        variant={roadmap.chapterNumber === null ? 'info' : 'neutral'}
                      />
                    ) : null}
                  </HStack>
                  <Heading level={3}>{titleOnly(roadmap)}</Heading>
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
  );
}
