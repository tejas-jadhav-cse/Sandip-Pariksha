'use client';

import {useEffect, useRef, useState} from 'react';
import {useFormatter, useTranslations} from 'next-intl';
import {Text} from '@astryxdesign/core/Text';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import type {ActivityGrid, DayCounts, GridCell} from '@/lib/analytics/activity-grid';
import {MotionOnce} from '@/components/MotionOnce';
import styles from './ActivityMap.module.css';

/**
 * The GitHub-style activity map (v2 §1.4).
 *
 * Weeks are columns, Sunday at the top; five shades from the success token,
 * mixed with the card colour so the scale holds in light and dark. To a
 * screen reader the map is one picture with a one-sentence summary (active
 * days and the current streak), not ~360 separate images; the squares keep
 * their tooltips for a pointer, and the line under the map says the same.
 *
 * The 52-week map is wider than a phone. It scrolls sideways inside its card,
 * starting at the right-hand end — this week is what a student looks for.
 */

const SHADE_CLASS = [styles.s0, styles.s1, styles.s2, styles.s3, styles.s4] as const;

export function ActivityMap({
  grid,
  activeDays,
  weeks,
  streak = 0,
  size = 'compact',
}: {
  grid: ActivityGrid;
  activeDays: number;
  weeks: number;
  /** The current streak, for the map's spoken summary. */
  streak?: number;
  size?: 'compact' | 'full';
}) {
  const t = useTranslations('activity');
  const format = useFormatter();
  const scroller = useRef<HTMLDivElement>(null);
  // Tooltips come after hydration. Each one takes a React id, and with the
  // 52-week map's ~360 cells inside the page frame the ids the server and
  // the browser generated stopped matching (D-137).
  const [hasTooltips, setHasTooltips] = useState(false);
  useEffect(() => setHasTooltips(true), []);

  // Opens on this week, at the right-hand end, on a phone where the map
  // scrolls sideways. Once was not enough: the first paint can be before the
  // phone layout, the fonts and the tooltips settle, when nothing overflows
  // yet. So it follows every size change until the student scrolls the map
  // themselves.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let touched = false;
    const toEnd = () => {
      if (!touched) element.scrollLeft = element.scrollWidth;
    };
    const stop = () => {
      touched = true;
    };
    toEnd();
    const observer = new ResizeObserver(toEnd);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    element.addEventListener('pointerdown', stop, {passive: true});
    element.addEventListener('touchstart', stop, {passive: true});
    element.addEventListener('wheel', stop, {passive: true});
    element.addEventListener('keydown', stop);
    return () => {
      observer.disconnect();
      element.removeEventListener('pointerdown', stop);
      element.removeEventListener('touchstart', stop);
      element.removeEventListener('wheel', stop);
      element.removeEventListener('keydown', stop);
    };
  }, []);

  // "14 Dec", day first, as the owner writes it — not the en-US "Dec 14".
  const dayLabel = (day: string) =>
    `${Number(day.slice(8, 10))} ${monthLabel(Number(day.slice(5, 7)))}`;

  const monthLabel = (month: number) =>
    format.dateTime(new Date(Date.UTC(2026, month - 1, 15)), {month: 'short', timeZone: 'UTC'});

  // The newest day in the map is today: it carries a soft outline (D-156).
  const today = grid.weeks
    .flat()
    .reduce<string>((last, cell) => (cell && cell.day > last ? cell.day : last), '');

  const describe = (cell: GridCell) => {
    const parts = (['practice', 'mock', 'paper', 'live'] as (keyof DayCounts)[])
      .filter((key) => cell.counts[key] > 0)
      .map((key) => t(key, {n: cell.counts[key]}));
    return `${dayLabel(cell.day)}: ${parts.length > 0 ? parts.join(', ') : t('none')}`;
  };

  return (
    <figure
      className={`${styles.figure} ${size === 'full' ? styles.full : styles.compact}`}
      data-motion-once="activity"
    >
      {/* The squares fill in column by column, once per session (D-156). */}
      <MotionOnce id="activity" />
      {/* Focusable, so a keyboard can scroll the map sideways on a narrow
          screen (axe: scrollable-region-focusable). */}
      <div className={styles.scroller} ref={scroller} tabIndex={0}>
        <div
          className={styles.map}
          style={{'--weeks': grid.weeks.length} as React.CSSProperties}
          role="img"
          aria-label={t('mapSummary', {days: activeDays, weeks, streak})}
        >
          <span className={styles.corner} aria-hidden="true" />
          <div className={styles.months} aria-hidden="true">
            {grid.months.map((entry) => (
              <span
                key={`${entry.column}-${entry.month}`}
                className={styles.month}
                style={{gridColumn: `${entry.column + 1} / span 3`}}
              >
                {monthLabel(entry.month)}
              </span>
            ))}
          </div>
          <div className={styles.weekdays} aria-hidden="true">
            <span />
            <span>{t('mon')}</span>
            <span />
            <span>{t('wed')}</span>
            <span />
            <span>{t('fri')}</span>
            <span />
          </div>
          <div className={styles.cells}>
            {grid.weeks.flatMap((week, column) =>
              week.map((cell, row) =>
                cell ? (
                  hasTooltips ? (
                    <Tooltip key={cell.day} content={describe(cell)} hasHoverIndication={false}>
                      <span
                        className={`${styles.cell} ${SHADE_CLASS[cell.shade]}`}
                        style={{
                          gridColumn: column + 1,
                          gridRow: row + 1,
                          ['--col' as string]: column,
                        }}
                        aria-hidden="true"
                        data-today={cell.day === today ? 'true' : undefined}
                        data-day={cell.day}
                        data-shade={cell.shade}
                      />
                    </Tooltip>
                  ) : (
                    <span
                      key={cell.day}
                      className={`${styles.cell} ${SHADE_CLASS[cell.shade]}`}
                      style={{
                        gridColumn: column + 1,
                        gridRow: row + 1,
                        ['--col' as string]: column,
                      }}
                      aria-hidden="true"
                      data-today={cell.day === today ? 'true' : undefined}
                      data-day={cell.day}
                      data-shade={cell.shade}
                    />
                  )
                ) : (
                  <span
                    key={`${column}-${row}`}
                    style={{gridColumn: column + 1, gridRow: row + 1}}
                    aria-hidden="true"
                  />
                ),
              ),
            )}
          </div>
        </div>
      </div>
      <figcaption className={styles.caption}>
        <Text type="supporting" color="secondary">
          {t('summary', {days: activeDays, weeks})}
        </Text>
        <span className={styles.legend} aria-hidden="true">
          <Text type="supporting" color="secondary">
            {t('less')}
          </Text>
          {SHADE_CLASS.map((shadeClass, index) => (
            <span key={index} className={`${styles.cell} ${shadeClass}`} />
          ))}
          <Text type="supporting" color="secondary">
            {t('more')}
          </Text>
        </span>
      </figcaption>
    </figure>
  );
}
