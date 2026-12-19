import {EXAM_LAYOUT} from './layout';

/**
 * Can this machine sit an exam? (spec §10.1, UI review 19 Dec 2026)
 *
 * Judged by the SCREEN, not the window. A maximised browser on a 1366 × 768
 * or 1024 × 768 lab PC has only 620–680 px of page height under its tabs and
 * address bar; the paper opens in full screen, where it has all 768. Asking
 * the window to be 768 px tall turned every lab PC away with "Open this exam
 * on a desktop" — at a desktop.
 *
 * And by the pointer: a touch-primary device (a phone, a tablet with no mouse)
 * is out however large its screen, because the board's exam is a desktop
 * application and this is practice for it.
 */

export interface DeviceFacts {
  /** `screen.width` / `screen.height`, in CSS pixels. */
  screenWidth: number;
  screenHeight: number;
  /** `(pointer: coarse)`: the primary pointer is a finger. */
  coarsePointer: boolean;
  /** `(any-pointer: fine)`: a mouse or trackpad is attached. */
  finePointer: boolean;
}

export function fitsExam(
  facts: DeviceFacts,
  min: {width: number; height: number} = {
    width: EXAM_LAYOUT.minWidth,
    height: EXAM_LAYOUT.minHeight,
  },
): boolean {
  const bigEnough = facts.screenWidth >= min.width && facts.screenHeight >= min.height;
  const touchPrimary = facts.coarsePointer || !facts.finePointer;
  return bigEnough && !touchPrimary;
}

/** The facts, read from the browser. Only call this in an effect. */
export function readDeviceFacts(): DeviceFacts {
  const media = (query: string, fallback: boolean) =>
    typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : fallback;
  return {
    screenWidth: window.screen?.width ?? window.innerWidth,
    screenHeight: window.screen?.height ?? window.innerHeight,
    coarsePointer: media('(pointer: coarse)', false),
    finePointer: media('(any-pointer: fine)', true),
  };
}
