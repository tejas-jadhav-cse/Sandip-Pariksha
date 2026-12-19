'use client';

import {useTranslations} from 'next-intl';
import {EXAM_PALETTE, PALETTE_LOOK, type PaletteStatus, paletteShadow} from './layout';
import styles from './Exam.module.css';

/**
 * The question palette (spec §10.1, §10.3).
 *
 * Five statuses, each with its own colour AND its own shape — square for the
 * three "not marked" states, circle for the two marked ones. The shape is not
 * decoration: roughly one boy in twelve cannot tell the green from the red,
 * and the board's own palette is the same way round.
 *
 * The current question carries a white inner ring and an accent outer ring on
 * top of whatever its status is, so "where am I" never costs a colour and
 * shows on the dark cells too (`paletteShadow`).
 */

export interface PaletteEntry {
  /** What the button says: 1, 2, 3 … or 8A / 8A-1 / 8A-2. */
  label: string;
  /** How it is read out: "8A, option 1" rather than "8A-1". */
  name: string;
  status: PaletteStatus;
  isCurrent: boolean;
}

export interface PaletteCounts {
  answered: number;
  notAnswered: number;
  notVisited: number;
  marked: number;
  answeredMarked: number;
}

export function Palette({
  sectionLabel,
  entries,
  counts,
  whole,
  onGo,
  onSubmit,
  isDisabled,
}: {
  sectionLabel: string;
  entries: PaletteEntry[];
  counts: PaletteCounts;
  whole: {answered: number; notAnswered: number; notVisited: number};
  onGo: (index: number) => void;
  onSubmit: () => void;
  isDisabled: boolean;
}) {
  const t = useTranslations('exam');

  const legend: {status: PaletteStatus; count: number; label: string; wide?: boolean}[] = [
    {status: 'answered', count: counts.answered, label: t('legend.answered')},
    {status: 'notAnswered', count: counts.notAnswered, label: t('legend.notAnswered')},
    {status: 'notVisited', count: counts.notVisited, label: t('legend.notVisited')},
    {status: 'marked', count: counts.marked, label: t('legend.marked')},
    {
      status: 'answeredMarked',
      count: counts.answeredMarked,
      label: t('legend.answeredMarked'),
      wide: true,
    },
  ];

  return (
    <aside className={styles.palette} aria-label={t('paletteLabel')}>
      <div className={styles.legend}>
        {legend.map((row) => {
          const look = PALETTE_LOOK[row.status];
          return (
            <div
              key={row.status}
              className={`${styles.legendRow} ${row.wide ? styles.legendWide : ''}`}
            >
              <span
                className={styles.legendChip}
                style={{
                  background: look.background,
                  color: look.color,
                  borderRadius: look.radius,
                  boxShadow: look.ring ?? undefined,
                }}
              >
                {row.count}
              </span>
              {row.label}
            </div>
          );
        })}
      </div>

      <div className={styles.paletteSection}>{sectionLabel}</div>

      <div className={styles.paletteGrid}>
        {entries.map((entry, index) => {
          const look = PALETTE_LOOK[entry.status];
          return (
            <button
              key={`${entry.label}-${index}`}
              type="button"
              disabled={isDisabled}
              onClick={() => onGo(index)}
              aria-current={entry.isCurrent ? 'true' : undefined}
              aria-label={t('paletteItem', {
                number: entry.name,
                status: t(`legend.${entry.status}`),
              })}
              className={styles.paletteButton}
              style={{
                background: look.background,
                color: look.color,
                borderRadius: look.radius,
                boxShadow: paletteShadow(entry.status, entry.isCurrent),
              }}
            >
              {entry.label}
            </button>
          );
        })}
      </div>

      <div className={styles.paletteFoot}>
        <div className={styles.paletteTotals}>
          {t('wholePaper', {
            answered: whole.answered,
            notAnswered: whole.notAnswered,
            notVisited: whole.notVisited,
          })}
        </div>
        <button type="button" className={styles.submit} onClick={onSubmit} disabled={isDisabled}>
          {t('submitPaper')}
        </button>
      </div>
    </aside>
  );
}

export {EXAM_PALETTE};
