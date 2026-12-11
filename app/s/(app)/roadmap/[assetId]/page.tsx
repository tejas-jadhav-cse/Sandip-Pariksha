import type {Viewport} from 'next';
import Link from 'next/link';
import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Heading} from '@astryxdesign/core/Heading';
import {requireUser} from '@/lib/auth/current-user';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {RoadmapViewer} from '@/components/roadmaps/RoadmapViewer';
import {roadmapForStudent} from '@/lib/roadmaps/viewer';
import styles from './page.module.css';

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

  const student = user.student;
  if (!student || !student.standardIsLive) {
    return <ComingSoon standardNumber={student?.standardNumber ?? 11} />;
  }

  const roadmap = await roadmapForStudent(student.streamCode, assetId);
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
        {roadmap.chapterCode ? (
          // The roadmap is for reading; the chapter page is where the quick
          // tests are (D-85). Neither is a dead end.
          <Link href={`/s/syllabus/${roadmap.chapterCode}`} className={styles.practise}>
            {t('practiseChapter')}
          </Link>
        ) : null}

        <nav className={styles.switcher} aria-label={t('otherRoadmaps')}>
          {roadmap.siblings.map((sibling) => (
            <Link key={sibling.id} href={`/s/roadmap/${sibling.id}`} className={styles.chip}>
              {sibling.chapterNumber === null ? t('overview') : sibling.chapterNumber}
            </Link>
          ))}
        </nav>
      </header>

      <RoadmapViewer roadmap={roadmap} lookAt={regionFrom(where)} />
    </div>
  );
}
