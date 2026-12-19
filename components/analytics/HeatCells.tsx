'use client';

import {memo, type ReactNode} from 'react';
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

/**
 * One heat-map cell on its own, for a heat-map laid out as a table (Batch
 * analytics' chapter × student matrix, spec §14.3): the same focusable
 * button and tooltip as `HeatCells`, with the colour class and any visible
 * text chosen by the caller.
 *
 * Memoised on its strings, because a batch's matrix is several hundred of
 * them and re-sorting the rows should not re-render every tooltip.
 */
export const HeatCell = memo(function HeatCell({
  title,
  className,
  children,
}: {
  /** The tooltip, and the button's accessible name. */
  title: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Tooltip content={title} touchTrigger="tap" hasHoverIndication={false}>
      <button type="button" className={className} aria-label={title}>
        {children}
      </button>
    </Tooltip>
  );
});
