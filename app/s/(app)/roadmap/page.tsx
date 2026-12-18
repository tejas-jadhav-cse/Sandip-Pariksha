import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {Text} from '@astryxdesign/core/Text';
import {Map as MapIcon} from 'lucide-react';
import {requireUser} from '@/lib/auth/current-user';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {type RoadmapPreviewCard, roadmapPreviewsForCourse} from '@/lib/roadmaps/viewer';
import {RoadmapThumbnail} from '@/components/roadmaps/RoadmapThumbnail';
import {Grid} from '@astryxdesign/core/Grid';
import {Section} from '@astryxdesign/core/Section';
import styles from './page.module.css';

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
    return <ComingSoon standardNumber={student?.standardNumber ?? 11} />;
  }

  const roadmaps = await roadmapPreviewsForCourse(student.streamCode);
  const complete = roadmaps.filter((roadmap) => roadmap.chapterNumber === null);
  const chapters = roadmaps.filter((roadmap) => roadmap.chapterNumber !== null);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('subtitle')}</Text>
      </header>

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
    </div>
  );
}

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
    <section className={styles.section}>
      <Heading level={2}>{title}</Heading>
      <Grid columns={{minWidth: 300, max: 4}} gap={4}>
        {roadmaps.map((roadmap) => (
          <Link key={roadmap.id} href={`/s/roadmap/${roadmap.id}`} className={styles.link}>
            <Card padding={0}>
              {/* The opening view of the map itself (fit to width, from the top). */}
              <RoadmapThumbnail src={roadmap.previewUrl} posterWidth={roadmap.width} />
              <Section variant="transparent" padding={4}>
                <div className={styles.cardBody}>
                  <div className={styles.cardHead}>
                    {/* Only a chapter gets an eyebrow: the complete map's
                        would repeat the title word for word underneath. */}
                    {roadmap.chapterNumber === null ? (
                      <span />
                    ) : (
                      <span className={styles.eyebrow}>
                        {t('chapterEyebrow', {number: roadmap.chapterNumber})}
                      </span>
                    )}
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
                  </div>
                  <Heading level={3}>{titleOnly(roadmap)}</Heading>
                  <Text type="supporting" color="secondary">
                    {t('branches', {count: roadmap.concepts})}
                  </Text>
                </div>
              </Section>
            </Card>
          </Link>
        ))}
      </Grid>
    </section>
  );
}
