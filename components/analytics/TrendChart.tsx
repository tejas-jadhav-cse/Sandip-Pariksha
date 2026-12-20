'use client';

import {useTranslations} from 'next-intl';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import {AppLink} from '@/components/AppLinkProvider';
import {dateTicks, xAt, yAt} from '@/lib/analytics/trend-axis';
import styles from './Progress.module.css';

/**
 * Score trend (v2 §6.2): the student's papers as a line, oldest to newest,
 * the class average dotted under it where there are enough classmates. Each
 * point says what it was on hover or focus and opens that paper's result.
 * Hand-built SVG (spec §4: no chart library), coloured by tokens.
 *
 * Only the lines are SVG, stretched to the plot's box (`preserveAspectRatio
 * none`, strokes that do not scale). The axis labels and the points are
 * HTML over it at their real size: a 640-unit-wide drawing scaled down to a
 * 390px phone had shrunk its labels to about 6px. The date axis names the
 * first and last paper and, where there is room, a few between.
 */

export interface TrendDatum {
  /** The attempt. */
  key: string;
  title: string;
  date: string;
  percent: number;
  partial: boolean;
  classAverage: number | null;
}

const TICKS = [0, 25, 50, 75, 100] as const;

export function TrendChart({points}: {points: TrendDatum[]}) {
  const t = useTranslations('progress');
  const count = points.length;

  const line = points
    .map((point, index) => `${index ? 'L' : 'M'}${xAt(index, count)},${yAt(point.percent)}`)
    .join(' ');
  const average = points
    .flatMap((point, index) =>
      point.classAverage === null ? [] : [[xAt(index, count), yAt(point.classAverage)]],
    )
    .map(([px, py], index) => `${index ? 'L' : 'M'}${px},${py}`)
    .join(' ');

  return (
    <figure className={styles.trend} aria-label={t('trendLabel', {count})} data-motion-inview="">
      <span className={styles.yAxis} aria-hidden="true">
        {TICKS.map((tick) => (
          <span key={tick} className={styles.yTick} style={{top: `${yAt(tick)}%`}}>
            {tick}%
          </span>
        ))}
      </span>

      <span className={styles.plot}>
        <svg
          data-motion-draw="reveal-x"
          className={styles.trendSvg}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          {TICKS.map((tick) => (
            <line
              key={tick}
              x1={0}
              x2={100}
              y1={yAt(tick)}
              y2={yAt(tick)}
              className={styles.grid}
            />
          ))}
          {average ? <path d={average} className={styles.average} /> : null}
          <path d={line} className={styles.line} />
        </svg>

        {/* The points: links to each paper's result, with a tooltip. */}
        {points.map((point, index) => (
          <Tooltip
            key={point.key}
            content={`${point.title} · ${point.date} · ${point.percent}%${
              point.partial ? ` (${t('partial')})` : ''
            }`}
            hasHoverIndication={false}
          >
            <AppLink
              href={`/s/result/${point.key}`}
              className={`${styles.point} ${point.partial ? styles.pointPartial : ''}`}
              style={{left: `${xAt(index, count)}%`, top: `${yAt(point.percent)}%`}}
              aria-label={t('pointLabel', {
                title: point.title,
                date: point.date,
                percent: point.percent,
              })}
            />
          </Tooltip>
        ))}
      </span>

      <span className={styles.xAxis} aria-hidden="true">
        {dateTicks(count).map(({index, minor}) => (
          <span
            key={index}
            className={`${styles.xTick} ${minor ? styles.xTickMinor : ''}`}
            data-edge={
              count < 2
                ? undefined
                : index === 0
                  ? 'start'
                  : index === count - 1
                    ? 'end'
                    : undefined
            }
            style={{left: `${xAt(index, count)}%`}}
          >
            {points[index]!.date}
          </span>
        ))}
      </span>
    </figure>
  );
}
