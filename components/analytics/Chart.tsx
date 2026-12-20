import styles from './Analytics.module.css';

/**
 * The charts the analytics screens draw (spec §4 Charts: hand-built SVG, no
 * chart library).
 *
 * Three shapes cover every design in §12 and §14 — a ring, a bar row, and a
 * grid of cells — so they live together and take their colours from Astryx
 * tokens. Each one is a plain element with an accessible label, because a
 * chart a screen reader reads as "image" is a chart half the class cannot
 * use.
 */

const BAND_CLASS = {
  none: styles.bandNone,
  low: styles.bandLow,
  mid: styles.bandMid,
  high: styles.bandHigh,
} as const;

export type Band = keyof typeof BAND_CLASS;

/**
 * The readiness ring on the student's home (design/StudentHome.dc.html).
 *
 * `shape="gauge"` draws three quarters of a circle open at the bottom, like a
 * dial: a full ring with a rounded arc starting at the top is how a loading
 * spinner looks, and on Home it was read as one.
 */
export function Ring({
  value,
  max = 100,
  size = 88,
  label,
  shape = 'ring',
}: {
  value: number;
  max?: number;
  size?: number;
  label: string;
  shape?: 'ring' | 'gauge';
}) {
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  // The part of the circle the track covers, and where it starts: the top
  // for a ring, the lower left for a gauge (135° clockwise from 3 o'clock).
  const sweep = shape === 'gauge' ? 0.75 : 1;
  const rotate = shape === 'gauge' ? 135 : -90;
  const track = sweep * circumference;
  const filled = Math.max(0, Math.min(1, max > 0 ? value / max : 0)) * track;

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={label}>
      <circle
        cx="50"
        cy="50"
        r={radius}
        fill="none"
        stroke="var(--color-background-gray)"
        strokeWidth="10"
        strokeLinecap={shape === 'gauge' ? 'round' : undefined}
        strokeDasharray={`${track} ${circumference}`}
        transform={`rotate(${rotate} 50 50)`}
      />
      {/* A gauge at zero draws no dot at its start. */}
      {filled > 0 || shape === 'ring' ? (
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${filled} ${circumference}`}
          transform={`rotate(${rotate} 50 50)`}
        />
      ) : null}
    </svg>
  );
}

/**
 * One labelled bar, as used by syllabus progress, question-type accuracy and
 * content coverage.
 *
 * `band` colours it where the design does (accuracy); progress bars pass
 * nothing and stay accent.
 */
export function BarRow({
  label,
  value,
  caption,
  band,
  trailing,
}: {
  label: string;
  /** 0–1. */
  value: number;
  caption?: string;
  band?: Band;
  trailing?: string;
}) {
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100);

  return (
    <div className={styles.barRow}>
      <div className={styles.barHead}>
        <span>{label}</span>
        {caption ? <span className={styles.barCaption}>{caption}</span> : null}
      </div>
      <div
        className={styles.barTrack}
        data-motion-inview=""
        role="meter"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div
          className={`${styles.barFill} ${band ? BAND_CLASS[band] : ''}`}
          style={widthOf(percent)}
          data-motion-draw="grow-x"
        />
      </div>
      {trailing === undefined ? null : <span className={styles.barTrailing}>{trailing}</span>}
    </div>
  );
}

/**
 * The column chart: full-mock scores on /s/progress, weekly activity on a
 * student's profile.
 *
 * Labels are a row of their own under the baseline, not negative-margined
 * inside the plot. With a short chart and small values the overlapping
 * version put the week labels through the bars.
 */
export function Columns({
  bars,
  max,
  label,
  height = 200,
}: {
  bars: readonly {key: string; label: string; value: number; highlight?: boolean}[];
  max: number;
  label: string;
  height?: number;
}) {
  return (
    <figure className={styles.chart} role="img" aria-label={label} data-motion-inview="">
      <div className={styles.columns} style={{height}}>
        {bars.map((bar) => (
          <div key={bar.key} className={styles.column}>
            <span className={styles.columnValue}>{bar.value}</span>
            <div
              className={`${styles.columnBar} ${bar.highlight ? styles.columnBarOn : ''}`}
              style={heightOf(max > 0 ? bar.value / max : 0)}
              data-motion-draw="grow-y"
            />
          </div>
        ))}
      </div>
      <div className={styles.columnLabels}>
        {bars.map((bar) => (
          <span key={bar.key} className={styles.columnLabel}>
            {bar.label}
          </span>
        ))}
      </div>
    </figure>
  );
}

/**
 * The concept heat-map (spec §14.2): one cell per concept, coloured by band.
 *
 * Colour alone would fail a colour-blind teacher, so every cell carries its
 * concept name and percentage in its title and its accessible label.
 */
export function HeatRow({cells}: {cells: readonly {key: string; title: string; band: Band}[]}) {
  return (
    <div className={styles.heatRow}>
      {cells.map((cell) => (
        <span
          key={cell.key}
          className={`${styles.heatCell} ${BAND_CLASS[cell.band]}`}
          title={cell.title}
          aria-label={cell.title}
          role="img"
        />
      ))}
    </div>
  );
}

function widthOf(percent: number): React.CSSProperties {
  return {width: `${percent}%`};
}

function heightOf(fraction: number): React.CSSProperties {
  return {height: `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`};
}
