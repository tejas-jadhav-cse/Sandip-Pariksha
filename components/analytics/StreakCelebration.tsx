'use client';

import {useEffect, useRef} from 'react';
import {STREAK_MILESTONES, burstConfetti, milestoneToCelebrate} from '@/lib/motion/extras/confetti';

const KEY = 'sp-streak-celebrated';

/**
 * Wraps the streak chip; the first time a streak reaches 7, 30 or 100 days
 * on this device, a short confetti burst comes from the chip (D-156). Each
 * milestone plays once and never again, and lower milestones a student has
 * already passed are marked too, so a 45-day streak plays only 30's.
 */
export function StreakCelebration({streak, children}: {streak: number; children: React.ReactNode}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let seen: Set<number>;
    try {
      seen = new Set(JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as number[]);
    } catch {
      return;
    }
    const milestone = milestoneToCelebrate(streak, seen);
    if (milestone === null) return;
    for (const m of STREAK_MILESTONES) if (m <= milestone) seen.add(m);
    try {
      window.localStorage.setItem(KEY, JSON.stringify([...seen]));
    } catch {
      return;
    }
    const timer = window.setTimeout(() => burstConfetti(ref.current), 400);
    return () => window.clearTimeout(timer);
  }, [streak]);
  return (
    <span ref={ref} style={{display: 'inline-flex'}}>
      {children}
    </span>
  );
}
