'use client';

import {Tooltip} from '@astryxdesign/core/Tooltip';
import styles from './Analytics.module.css';
import type {Band} from './Chart';

const BAND_CLASS = {
  none: styles.bandNone,
  low: styles.bandLow,
  mid: styles.bandMid,
  high: styles.bandHigh,
} as const;

/**
 * The concept heat-map's cells (spec §14.2), as controls a teacher can reach.
 *
 * Chart.tsx's `HeatRow` draws them as hover-only spans: no keyboard, and on a
 * phone or a lab touch screen nothing at all. Here each cell is a button with
 * the concept's name and accuracy as its name, and an Astryx Tooltip that a
 * hover, a focus or a tap opens. Colour is never the only signal: the words
 * are in the name and the tooltip.
 */
export function HeatCells({cells}: {cells: readonly {key: string; title: string; band: Band}[]}) {
  return (
    <div className={styles.heatRow}>
      {cells.map((cell) => (
        <Tooltip key={cell.key} content={cell.title} touchTrigger="tap" hasHoverIndication={false}>
          <button
            type="button"
            className={`${styles.heatCell} ${styles.heatButton} ${BAND_CLASS[cell.band]}`}
            aria-label={cell.title}
          />
        </Tooltip>
      ))}
    </div>
  );
}
