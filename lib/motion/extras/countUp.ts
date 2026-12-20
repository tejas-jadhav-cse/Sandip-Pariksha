'use client';

import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {isMotionReduced} from '../index';

/**
 * count-up (D-153, lib/motion/extras): a number animates from 0, or from the
 * value it showed before, to its target over COUNT_UP_MS. Not an Astryx
 * pattern, so it lives in extras and can be removed in one change. Show it
 * with tabular figures (`.motion-tabular`) so the width never jumps. Under
 * Reduce motion the final number shows at once.
 */
export const COUNT_UP_MS = 600;

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Decelerating curve (cubic ease-out), close to Astryx's entrance feel. */
export function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - (1 - c) ** 3;
}

/** The value shown at `progress` (0..1), rounded to `decimals`. */
export function countUpValue(from: number, to: number, progress: number, decimals = 0): number {
  const raw = from + (to - from) * easeOutCubic(progress);
  const f = 10 ** decimals;
  return Math.round(raw * f) / f;
}

/**
 * The live value of a count-up to `target`. It starts at `from` (default 0)
 * on mount, and from the shown value on each later change, so a returning
 * student sees a small real change rather than a climb from zero.
 */
export function useCountUp(
  target: number,
  {
    from = 0,
    decimals = 0,
    durationMs = COUNT_UP_MS,
  }: {from?: number; decimals?: number; durationMs?: number} = {},
): number {
  const [value, setValue] = useState(target);
  const shown = useRef(from);

  // Layout effect: the first frame after hydration already shows the start
  // value, never the target and then a drop back to the start.
  useIsomorphicLayoutEffect(() => {
    const start = shown.current;
    if (isMotionReduced() || start === target) {
      shown.current = target;
      setValue(target);
      return;
    }
    let frame = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const v = countUpValue(start, target, p, decimals);
      shown.current = v;
      setValue(v);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // Interrupted (new target or unmount): the next run starts from where this stopped.
    return () => cancelAnimationFrame(frame);
  }, [target, decimals, durationMs]);

  return value;
}
