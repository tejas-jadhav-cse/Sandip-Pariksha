'use client';

import {isMotionReduced} from '../index';

/**
 * A very short vibration on phones that have one (D-159, lib/motion/extras):
 * `navigator.vibrate`, which Android browsers implement and iOS Safari does
 * not. Off when motion is reduced on this device, and never called from an
 * exam paper. Used for a correct practice answer and the live lobby.
 */
export function haptic(ms = 10): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  if (isMotionReduced()) return;
  try {
    navigator.vibrate(ms);
  } catch {
    // Blocked (no user gesture yet): nothing to do.
  }
}
