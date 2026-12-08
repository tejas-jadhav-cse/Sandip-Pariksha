/**
 * Deterministic randomness for the paper engine (spec §8.2).
 *
 * Every attempt stores a `shuffleSeed`; the display order is derived from it
 * on the fly rather than persisted, so a reconnecting student sees the same
 * paper in the same order and faculty can reproduce exactly what was shown.
 * `Math.random` would make that impossible.
 *
 * mulberry32: 32-bit state, one multiply-xorshift round, uniform enough for
 * shuffling a question list and nowhere near good enough for anything
 * security-related — tokens and passwords use `node:crypto` instead.
 */
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates, on a copy. Same seed in, same order out. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The first `count` of a shuffled copy — never the same item twice. */
export function pick<T>(items: readonly T[], count: number, rng: Rng): T[] {
  return shuffle(items, rng).slice(0, Math.max(0, count));
}

/** A seed for a fresh attempt. Not secret: it only decides display order. */
export function newShuffleSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}
