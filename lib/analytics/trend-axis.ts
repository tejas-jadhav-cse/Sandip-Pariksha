/**
 * Where things sit on My progress's score-trend chart (TrendChart.tsx), in
 * the plot's own 0–100 space. Pure, so the axis arithmetic is unit-tested.
 */

/** Kept off the plot's edges so the first and last point are not cut in half. */
const INSET = 3;

/** Where point `index` of `count` sits across the plot, 0–100. */
export function xAt(index: number, count: number): number {
  return count <= 1 ? 50 : INSET + (index / (count - 1)) * (100 - 2 * INSET);
}

/** A percentage's height in the plot, 0 (top) – 100 (bottom). */
export function yAt(percent: number): number {
  return 100 - Math.max(0, Math.min(100, percent));
}

/**
 * Which points get a date under the axis: always the first and the last, and
 * up to `most` in all, evenly spread. The in-between ones are `minor`, the
 * ones a phone hides.
 */
export function dateTicks(count: number, most = 6): {index: number; minor: boolean}[] {
  if (count <= 0) return [];
  if (count === 1) return [{index: 0, minor: false}];
  const wanted = Math.max(2, Math.min(count, most));
  const picks = new Set<number>();
  for (let step = 0; step < wanted; step += 1) {
    picks.add(Math.round((step / (wanted - 1)) * (count - 1)));
  }
  return [...picks]
    .sort((a, b) => a - b)
    .map((index) => ({index, minor: index !== 0 && index !== count - 1}));
}
