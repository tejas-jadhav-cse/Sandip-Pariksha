'use client';

import {useEffect, useState} from 'react';
import {useCountUp} from './countUp';

/**
 * A number that counts up to its value (D-156, lib/motion/extras). With a
 * `storageKey` it starts from the value last shown on this device, so a
 * returning student sees the real, small change; the first time there is no
 * earlier value and the number simply shows (no climb from zero over a
 * number the page has already painted). Tabular figures keep its width.
 */
export function CountUp({
  value,
  storageKey,
  decimals = 0,
}: {
  value: number;
  storageKey: string;
  decimals?: number;
}) {
  const [from] = useState(() => readLast(storageKey, value));
  const shown = useCountUp(value, {from, decimals});
  useEffect(() => {
    if (shown === value) writeLast(storageKey, value);
  }, [shown, value, storageKey]);
  return <span className="motion-tabular">{shown}</span>;
}

const PREFIX = 'sp-last-';

function readLast(key: string, fallback: number): number {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
}

function writeLast(key: string, value: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFIX + key, String(value));
  } catch {
    // Storage full or blocked: next time counts from the page's own value.
  }
}
