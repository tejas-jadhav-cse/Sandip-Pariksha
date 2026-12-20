/**
 * Stagger: children appear STAGGER_STEP_MS apart, capped at STAGGER_CAP — the
 * rest appear together with the last (spec of the motion brief, §1). The CSS
 * pattern (`.motion-stagger`) does this with :nth-child; this is for lists
 * rendered from data, which set `--motion-index` themselves.
 */
export const STAGGER_STEP_MS = 30;
export const STAGGER_CAP = 8;

/** The position to stagger an item at: 0..STAGGER_CAP-1. */
export function staggerIndex(index: number): number {
  if (!Number.isFinite(index) || index < 0) return 0;
  return Math.min(Math.floor(index), STAGGER_CAP - 1);
}
