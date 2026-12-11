import Link from 'next/link';
import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Heading} from '@astryxdesign/core/Heading';
import {requireUser} from '@/lib/auth/current-user';
import {RoadmapViewer} from '@/components/roadmaps/RoadmapViewer';
import {roadmapForStudent} from '@/lib/roadmaps/viewer';
import styles from './page.module.css';

/**
 * One roadmap on the whiteboard (M10A §5).
 *
 * Nothing about opening it is recorded. The poster is read the way a poster
 * on a wall is read.
 */
export const dynamic = 'force-dynamic';

export default async function RoadmapPage({params}: {params: Promise<{assetId: string}>}) {
  const {assetId} = await params;
  const user = await requireUser(`/s/roadmap/${assetId}`);
  const t = await getTranslations('roadmap');

  const roadmap = user.student ? await roadmapForStudent(user.student.streamCode, assetId) : null;
  if (!roadmap) notFound();

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titles}>
          <Link href="/s/roadmap" className={styles.back}>
            {t('allRoadmaps')}
          </Link>
          <Heading level={1}>{roadmap.title}</Heading>
        </div>
        <nav className={styles.switcher} aria-label={t('otherRoadmaps')}>
          {roadmap.siblings.map((sibling) => (
            <Link key={sibling.id} href={`/s/roadmap/${sibling.id}`} className={styles.chip}>
              {sibling.chapterNumber === null ? t('overview') : sibling.chapterNumber}
            </Link>
          ))}
        </nav>
      </header>

      <RoadmapViewer roadmap={roadmap} />
    </div>
  );
}
