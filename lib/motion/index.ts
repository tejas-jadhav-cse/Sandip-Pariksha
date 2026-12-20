'use client';

import {useSyncExternalStore} from 'react';
import {
  MOTION_CHANGE_EVENT,
  MOTION_STORAGE_KEY,
  applyMotionPreference,
  parseMotionPreference,
  resolveReducedMotion,
  type MotionPreference,
} from './preference';

export * from './preference';
export {STAGGER_CAP, STAGGER_STEP_MS, staggerIndex} from './stagger';

/**
 * The motion system's script side (D-153, docs/motion.md). The CSS side —
 * tokens and the ready-made patterns — is lib/motion/motion.css. Every token
 * there is an Astryx motion token; this file only reads them.
 */

const OS_QUERY = '(prefers-reduced-motion: reduce)';

export function readMotionPreference(): MotionPreference {
  try {
    return parseMotionPreference(window.localStorage.getItem(MOTION_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function setMotionPreference(pref: MotionPreference): void {
  try {
    if (pref === 'system') window.localStorage.removeItem(MOTION_STORAGE_KEY);
    else window.localStorage.setItem(MOTION_STORAGE_KEY, pref);
  } catch {
    // Private mode or storage full: the choice still holds for this page.
  }
  applyMotionPreference(document.documentElement, pref);
  window.dispatchEvent(new Event(MOTION_CHANGE_EVENT));
}

/** Whether motion is reduced right now (the device choice, else the OS). */
export function isMotionReduced(): boolean {
  if (typeof window === 'undefined') return false;
  return resolveReducedMotion(readMotionPreference(), window.matchMedia(OS_QUERY).matches);
}

/** Whether the primary pointer is a finger (Astryx's touch cross-fade rule). */
export function isCoarsePointer(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(OS_QUERY);
  query.addEventListener('change', onChange);
  window.addEventListener(MOTION_CHANGE_EVENT, onChange);
  // Another tab changed the choice.
  window.addEventListener('storage', onChange);
  return () => {
    query.removeEventListener('change', onChange);
    window.removeEventListener(MOTION_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** The device's choice, live. Server render: 'system'. */
export function useMotionPreference(): MotionPreference {
  return useSyncExternalStore(subscribe, readMotionPreference, () => 'system');
}

/**
 * Whether to reduce motion, live. Server render assumes reduced, so nothing
 * animates before the client knows (no entrance plays twice on hydration).
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, isMotionReduced, () => true);
}

/**
 * A motion token's value in ms, for the Web Animations API (Astryx: "read a
 * token's value with getComputedStyle first"). Reads the reduced value too,
 * since motion.css zeroes the app tokens under Reduce motion.
 */
export function motionMs(token: `--${string}`, element: Element = document.documentElement): number {
  const raw = getComputedStyle(element).getPropertyValue(token).trim();
  if (!raw) return 0;
  const n = parseFloat(raw);
  if (Number.isNaN(n)) return 0;
  return raw.endsWith('ms') ? n : n * 1000;
}

/** A motion token's raw value (an easing curve, say), for the Web Animations API. */
export function motionValue(token: `--${string}`, element: Element = document.documentElement): string {
  return getComputedStyle(element).getPropertyValue(token).trim();
}
