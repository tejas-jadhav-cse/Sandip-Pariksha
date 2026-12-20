'use client';

import {useEffect, useRef} from 'react';
import {burstConfetti} from '@/lib/motion/extras/confetti';

/**
 * One small confetti burst when a practice session ends at 80 % or more
 * (D-156). It plays once, when the summary first shows; Reduce motion
 * switches it off (burstConfetti checks).
 */
export function SessionCelebration({isEarned}: {isEarned: boolean}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!isEarned) return;
    const timer = window.setTimeout(() => burstConfetti(ref.current), 300);
    return () => window.clearTimeout(timer);
  }, [isEarned]);
  return <span ref={ref} aria-hidden="true" />;
}
