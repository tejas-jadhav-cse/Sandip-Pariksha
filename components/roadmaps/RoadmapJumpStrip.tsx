'use client';

import Link from 'next/link';
import {Map} from 'lucide-react';
import {useEffect, useRef} from 'react';
import {useTranslations} from 'next-intl';
import {chapterColour} from '@/lib/roadmaps/chapter-colours';
import styles from './RoadmapJumpStrip.module.css';

/**
 * Moving between the roadmaps of one subject (M10A polish, item 2).
 *
 * It was a row of bare numbers with the current one missing from it, which
 * said neither what it was for nor where you were. Now the one you are on is
 * spelled out and the rest are numbers — the shape a reader can scan, with
 * the answer to "where am I" never more than one glance.
 *
 * The expanded pill is the whole point: a strip of identical circles is a
 * pagination control, and this is not pagination. Naming the current chapter
 * turns it into a place.
 */

export interface JumpTarget {
  /** Null for the subject's complete-syllabus map, which comes first. */
  chapterNumber: number | null;
  title: string;
  /** Null when this chapter has no roadmap yet; the item is then disabled. */
  href: string | null;
}

/** About as much as fits before the strip starts pushing the toolbar around. */
const MAX_TITLE = 28;

function shorten(title: string): string {
  return title.length <= MAX_TITLE ? title : `${title.slice(0, MAX_TITLE - 1).trimEnd()}…`;
}

export function RoadmapJumpStrip({
  targets,
  currentChapter,
}: {
  targets: JumpTarget[];
  /** Null means the complete-syllabus map is the one open. */
  currentChapter: number | null;
}) {
  const t = useTranslations('roadmap');
  const strip = useRef<HTMLDivElement>(null);

  /**
   * Bring the open one into view.
   *
   * On a phone the strip scrolls, and chapter 6 is off the end of it — so a
   * student on chapter 6 would open on a strip that looks like it stops at 3.
   */
  useEffect(() => {
    strip.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({block: 'nearest', inline: 'center'});
  }, [currentChapter]);

  return (
    <nav className={styles.wrap} aria-label={t('jumpNav')}>
      <span className={styles.label}>{t('jumpTo')}</span>

      <div className={styles.strip} ref={strip}>
        {targets.map((target) => {
          const isCurrent = target.chapterNumber === currentChapter;
          const colour = chapterColour(target.chapterNumber);
          const short =
            target.chapterNumber === null ? t('completeSyllabus') : String(target.chapterNumber);

          // A chapter with no roadmap is shown rather than hidden: the gap is
          // information, and a teacher is more likely to fill it if students
          // can see it is empty.
          if (!target.href) {
            return (
              <span
                key={target.chapterNumber ?? 'complete'}
                className={styles.item}
                data-shape="compact"
                data-disabled="true"
                title={t('comingSoon')}
                aria-label={`${target.title} — ${t('comingSoon')}`}
              >
                {target.chapterNumber === null ? <Map size={16} aria-hidden /> : short}
              </span>
            );
          }

          return (
            <Link
              key={target.chapterNumber ?? 'complete'}
              href={target.href}
              className={styles.item}
              data-shape={isCurrent ? 'expanded' : 'compact'}
              style={isCurrent ? {borderBottomColor: colour.line} : undefined}
              aria-current={isCurrent ? 'page' : undefined}
              title={target.title}
              aria-label={target.title}
            >
              {isCurrent ? (
                shorten(target.title)
              ) : target.chapterNumber === null ? (
                <Map size={16} aria-hidden />
              ) : (
                short
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
