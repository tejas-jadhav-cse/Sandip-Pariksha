import type {Viewport} from 'next';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Heading} from '@astryxdesign/core/Heading';
import {requireAction} from '@/lib/auth/current-user';
import {RoadmapViewer} from '@/components/roadmaps/RoadmapViewer';
import {roadmapForFaculty} from '@/lib/roadmaps/viewer';
import styles from './page.module.css';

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

export default async function RoadmapPreview({params}: {params: Promise<{assetId: string}>}) {
  const {assetId} = await params;
  await requireAction('roadmaps.manage');
  const t = await getTranslations('roadmapBoard');

  const roadmap = await roadmapForFaculty(assetId);
  if (!roadmap) notFound();

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titles}>
          <Link href="/f/roadmaps" className={styles.back}>
            {t('backToBoard')}
          </Link>
          <div className={styles.headline}>
            <Heading level={1}>{roadmap.title}</Heading>
            <Badge label={t('previewBadge')} variant="info" />
          </div>
        </div>
      </header>

      <RoadmapViewer roadmap={roadmap} />
    </div>
  );
}
