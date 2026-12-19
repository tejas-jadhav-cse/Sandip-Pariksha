/**
 * The checking screen's keyboard (spec §12.3: "digits set marks, Enter
 * saves"). Pure, and free of the DOM, so it can be tested and imported by the
 * client component alike.
 *
 * Q7 is marked out of 2 and Q8 out of 5, both in halves (spec §9.2), so a
 * digit alone cannot give 1½:
 *
 * - `0`–`9` give that many whole marks (ignored above the question's marks);
 * - `.` or `h` adds a half to a whole mark: `1` then `.` is 1½;
 * - `-` takes a half off, `=` or `+` adds one.
 */

/** The mark a key gives, or `undefined` when the key is not a marks key. */
export function markFromKey(key: string, current: number | null, max: number): number | undefined {
  if (/^[0-9]$/.test(key)) {
    const value = Number(key);
    return value <= max ? value : undefined;
  }

  if (key === '.' || key === 'h' || key === 'H' || key === '½') {
    const whole = current === null ? 0 : Math.floor(current);
    const next = whole + 0.5;
    return next <= max ? next : undefined;
  }

  if (key === '=' || key === '+') {
    const next = current === null ? 0.5 : current + 0.5;
    return next <= max ? next : undefined;
  }

  if (key === '-') {
    if (current === null) return undefined;
    return Math.max(0, current - 0.5);
  }

  return undefined;
}

/** What `markFromKey` and Enter need to know about where focus is. */
export interface FocusTarget {
  tagName: string;
  /** For INPUT: its `type`. */
  type?: string;
  isContentEditable?: boolean;
}

/**
 * Is focus somewhere typing goes — so a digit is a digit, not a mark?
 *
 * The remark and reason boxes, mainly. The marks radios are not: a digit
 * there gives a mark like anywhere else.
 */
export function isTypingTarget(target: FocusTarget | null): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !['radio', 'checkbox'].includes((target.type ?? 'text').toLowerCase());
  return false;
}

/**
 * Does Enter save here?
 *
 * Not on a link or a button — Enter already means "press this" there, and a
 * teacher tabbing to Previous must not save instead — and not where typing
 * goes. On the page itself or on a marks radio, it saves.
 */
export function enterSaves(target: FocusTarget | null): boolean {
  if (!target) return true;
  const tag = target.tagName.toUpperCase();
  if (tag === 'A' || tag === 'BUTTON') return false;
  if (tag === 'INPUT') return (target.type ?? 'text').toLowerCase() === 'radio';
  return !isTypingTarget(target);
}
