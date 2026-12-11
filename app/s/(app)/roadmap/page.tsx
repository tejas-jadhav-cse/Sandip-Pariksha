import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {Text} from '@astryxdesign/core/Text';
import {requireUser} from '@/lib/auth/current-user';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {roadmapsForCourse} from '@/lib/roadmaps/viewer';
import styles from './page.module.css';

/**
 * Every roadmap a student can open (M10A §5).
 *
 * The complete-syllabus map first, then the chapters in syllabus order — the
 * shape of the subject, not the order they happened to be uploaded in.
 */
export const dynamic = 'force-dynamic';

export default async function RoadmapIndex() {
  const user = await requireUser('/s/roadmap');
  const t = await getTranslations('roadmap');

  // Std 11 is built and seeded but not launched, so every content area says
  // so (spec §1, §2.5) — and this is now where /s/syllabus sends everybody.
  const student = user.student;
  if (!student || !student.standardIsLive) {
    return <ComingSoon standardNumber={student?.standardNumber ?? 11} />;
  }

  const roadmaps = await roadmapsForCourse(student.streamCode);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Heading level={1}>{t('title')}</Heading>
        <Text type="supporting">{t('subtitle')}</Text>
      </header>

      {roadmaps.length === 0 ? (
        <EmptyState title={t('noneTitle')} description={t('noneBody')} />
      ) : (
        <ul className={styles.grid}>
          {roadmaps.map((roadmap) => (
            <li key={roadmap.id}>
              <Link href={`/s/roadmap/${roadmap.id}`} className={styles.cardLink}>
                <Card className={styles.card}>
                  <div className={styles.cardHead}>
                    <Heading level={3}>{roadmap.title}</Heading>
                    {roadmap.chapterNumber === null ? (
                      <Badge label={t('completeSyllabus')} variant="info" />
                    ) : null}
                  </div>
                  <Text type="supporting">
                    {t('branches', {count: roadmap.concepts})} · {roadmap.width}×{roadmap.height}
                  </Text>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
