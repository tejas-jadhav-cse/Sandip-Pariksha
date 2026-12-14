'use client';

import {useTranslations} from 'next-intl';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import styles from './Progress.module.css';

/**
 * Score trend (v2 §6.2): the student's papers as a line, oldest to newest,
 * the class average dotted under it where there are enough classmates. Each
 * point says what it was on hover or focus. Hand-built SVG (spec §4: no
 * chart library), coloured by tokens.
 */

export interface TrendDatum {
  key: string;
  title: string;
  date: string;
  percent: number;
  partial: boolean;
  classAverage: number | null;
}

const W = 640;
const H = 220;
const PAD = {top: 12, right: 16, bottom: 28, left: 36};

export function TrendChart({points}: {points: TrendDatum[]}) {
  const t = useTranslations('progress');
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (index: number) =>
    PAD.left + (points.length === 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);
  const y = (percent: number) =>
    PAD.top + innerH - (Math.max(0, Math.min(100, percent)) / 100) * innerH;

  const line = points
    .map((point, index) => `${index ? 'L' : 'M'}${x(index)},${y(point.percent)}`)
    .join(' ');
  const average = points
    .map((point, index) => (point.classAverage === null ? null : [x(index), y(point.classAverage)]))
    .filter((entry): entry is number[] => entry !== null)
    .map(([px, py], index) => `${index ? 'L' : 'M'}${px},${py}`)
    .join(' ');

  return (
    <div className={styles.trend}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={styles.trendSvg}
        role="img"
        aria-label={t('trendLabel', {count: points.length})}
      >
        {[0, 25, 50, 75, 100].map((tick) => (
          <g key={tick}>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(tick)}
              y2={y(tick)}
              className={styles.grid}
            />
            <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" className={styles.axis}>
              {tick}%
            </text>
          </g>
        ))}
        {average ? <path d={average} className={styles.average} /> : null}
        <path d={line} className={styles.line} />
      </svg>
      {/* The points are HTML over the SVG, so each can carry a real tooltip
          and take keyboard focus. */}
      {points.map((point, index) => (
        <Tooltip
          key={point.key}
          content={`${point.title} · ${point.date} · ${point.percent}%${
            point.partial ? ` (${t('partial')})` : ''
          }`}
          hasHoverIndication={false}
        >
          <button
            type="button"
            className={`${styles.point} ${point.partial ? styles.pointPartial : ''}`}
            style={{left: `${(x(index) / W) * 100}%`, top: `${(y(point.percent) / H) * 100}%`}}
            aria-label={t('pointLabel', {
              title: point.title,
              date: point.date,
              percent: point.percent,
            })}
          />
        </Tooltip>
      ))}
    </div>
  );
}
