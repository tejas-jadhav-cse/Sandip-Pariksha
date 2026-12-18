'use client';

import {useEffect, useRef, useState} from 'react';
import {useFormatter, useTranslations} from 'next-intl';
import {Text} from '@astryxdesign/core/Text';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import type {ActivityGrid, DayCounts, GridCell} from '@/lib/analytics/activity-grid';
import styles from './ActivityMap.module.css';

/**
 * The GitHub-style activity map (v2 §1.4).
 *
 * Weeks are columns, Sunday at the top; five shades from the success token,
 * mixed with the card colour so the scale holds in light and dark. Every
 * square carries its own aria-label, and the summary line under the map says
 * the same thing in one sentence for anyone not reading squares.
 *
 * The 52-week map is wider than a phone. It scrolls sideways inside its card,
 * starting at the right-hand end — this week is what a student looks for.
 */

const SHADE_CLASS = [styles.s0, styles.s1, styles.s2, styles.s3, styles.s4] as const;

export function ActivityMap({
  grid,
  activeDays,
  weeks,
  size = 'compact',
}: {
  grid: ActivityGrid;
  activeDays: number;
  weeks: number;
  size?: 'compact' | 'full';
}) {
  const t = useTranslations('activity');
  const format = useFormatter();
  const scroller = useRef<HTMLDivElement>(null);
  // Tooltips come after hydration. Each one takes a React id, and with the
  // 52-week map's ~360 cells inside the page frame the ids the server and
  // the browser generated stopped matching (D-137). Until then each cell
  // still says the same thing through its aria-label.
  const [hasTooltips, setHasTooltips] = useState(false);
  useEffect(() => setHasTooltips(true), []);

  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollLeft = element.scrollWidth;
  }, []);

  // "14 Dec", day first, as the owner writes it — not the en-US "Dec 14".
  const dayLabel = (day: string) =>
    `${Number(day.slice(8, 10))} ${monthLabel(Number(day.slice(5, 7)))}`;

  const monthLabel = (month: number) =>
    format.dateTime(new Date(Date.UTC(2026, month - 1, 15)), {month: 'short', timeZone: 'UTC'});

  const describe = (cell: GridCell) => {
    const parts = (['practice', 'mock', 'paper', 'live'] as (keyof DayCounts)[])
      .filter((key) => cell.counts[key] > 0)
      .map((key) => t(key, {n: cell.counts[key]}));
    return `${dayLabel(cell.day)}: ${parts.length > 0 ? parts.join(', ') : t('none')}`;
  };

  return (
    <figure className={`${styles.figure} ${size === 'full' ? styles.full : styles.compact}`}>
      <div className={styles.scroller} ref={scroller}>
        <div
          className={styles.map}
          style={{'--weeks': grid.weeks.length} as React.CSSProperties}
          role="group"
          aria-label={t('mapLabel', {weeks})}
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
                        style={{gridColumn: column + 1, gridRow: row + 1}}
                        role="img"
                        aria-label={describe(cell)}
                        tabIndex={-1}
                        data-day={cell.day}
                        data-shade={cell.shade}
                      />
                    </Tooltip>
                  ) : (
                    <span
                      key={cell.day}
                      className={`${styles.cell} ${SHADE_CLASS[cell.shade]}`}
                      style={{gridColumn: column + 1, gridRow: row + 1}}
                      role="img"
                      aria-label={describe(cell)}
                      tabIndex={-1}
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
