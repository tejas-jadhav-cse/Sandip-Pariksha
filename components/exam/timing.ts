/**
 * Small clock rules for the exam screen (UI review, 19 Dec 2026), pure so
 * they can be tested without a browser.
 */

/** Minutes-left marks the screen announces as the clock passes them. */
export const TIME_MARKS_SECONDS: readonly number[] = [10 * 60, 5 * 60, 60];

/**
 * The mark the clock has just passed, going from `previous` to `next`
 * seconds left, or null. A page that loads with five minutes already gone
 * has passed nothing: only a crossing seen while the paper is open counts.
 */
export function crossedMark(
  previous: number | null,
  next: number | null,
  marks: readonly number[] = TIME_MARKS_SECONDS,
): number | null {
  if (previous === null || next === null || next >= previous) return null;
  const passed = marks.filter((mark) => previous > mark && next <= mark);
  // A jump past two marks at once (a laptop that slept) names the later one.
  return passed.length > 0 ? Math.min(...passed) : null;
}

/**
 * How long to wait before trying a failed submit again: 2 s, 4 s, 8 s … up to
 * 30 s. The answers are saved and the server ends the paper at its deadline
 * regardless, so there is never a reason to hammer it.
 */
export function submitRetryDelay(failures: number): number {
  const step = Math.max(1, Math.floor(failures));
  return Math.min(30_000, 2_000 * 2 ** (step - 1));
}

/**
 * Seconds left on a deadline, by the server's clock: `offsetMs` is how far
 * this browser's clock runs ahead of the server's.
 */
export function secondsLeftOn(
  deadlineAt: string | null,
  offsetMs: number,
  nowMs: number,
): number | null {
  if (!deadlineAt) return null;
  return Math.max(0, Math.floor((new Date(deadlineAt).getTime() - (nowMs - offsetMs)) / 1000));
}
