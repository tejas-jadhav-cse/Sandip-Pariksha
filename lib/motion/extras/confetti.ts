'use client';

import {isMotionReduced} from '../index';

/**
 * A small confetti burst for a milestone (D-156, lib/motion/extras): about
 * 40 pieces from an element, ~800 ms, on a canvas laid over the page that
 * ignores the pointer and is removed when done. Colours are the theme's
 * status tokens. No library. Never under Reduce motion, never on an exam
 * screen (only Home and the practice summary call it).
 */
export const CONFETTI_MS = 800;

const TOKENS = [
  '--color-success',
  '--color-warning',
  '--color-info',
  '--color-text-purple',
  '--color-accent',
];

export function burstConfetti(from: Element | null): void {
  if (!from || isMotionReduced() || typeof document === 'undefined') return;
  const rect = from.getBoundingClientRect();
  const styles = getComputedStyle(document.documentElement);
  const colours = TOKENS.map((token) => styles.getPropertyValue(token).trim()).filter(Boolean);
  const dpr = window.devicePixelRatio || 1;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    zIndex: '2147483647',
  });
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  ctx.scale(dpr, dpr);
  const x0 = rect.left + rect.width / 2;
  const y0 = rect.top + rect.height / 2;
  const pieces = Array.from({length: 40}, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9;
    const speed = 4 + Math.random() * 5;
    return {
      x: x0,
      y: y0,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 4 + Math.random() * 4,
      spin: Math.random() * Math.PI,
      colour: colours[i % colours.length] || 'currentColor',
    };
  });
  const t0 = performance.now();
  const frame = (now: number) => {
    const t = (now - t0) / CONFETTI_MS;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (t >= 1) {
      canvas.remove();
      return;
    }
    ctx.globalAlpha = 1 - t * t;
    for (const p of pieces) {
      p.vy += 0.25;
      p.x += p.vx;
      p.y += p.vy;
      p.spin += 0.2;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.spin);
      ctx.fillStyle = p.colour;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Streak milestones that celebrate, once each per device. */
export const STREAK_MILESTONES = [7, 30, 100] as const;

/** The highest milestone reached and not yet celebrated, or null. */
export function milestoneToCelebrate(streak: number, seen: ReadonlySet<number>): number | null {
  const reached = STREAK_MILESTONES.filter((m) => streak >= m);
  const top = reached[reached.length - 1];
  return top !== undefined && !seen.has(top) ? top : null;
}
