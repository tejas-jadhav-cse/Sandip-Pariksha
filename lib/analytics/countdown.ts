/**
 * Days from today to the HSC board exam, for the countdown beside the Home
 * greeting (D-121).
 *
 * `examDate` is the super admin's `board.examDate` setting, a plain
 * `YYYY-MM-DD` day with no time or zone. "Today" is the calendar day in
 * Kolkata, never the server's own zone: a VM in UTC would otherwise count one
 * day too many from midnight to 5:30 every morning.
 *
 * Returns the whole number of days (0 on the exam day itself), or null when
 * there is nothing to show: no date set, a date that does not parse, or a
 * date that has already gone by. Null means the chip is not rendered at all.
 */
export function daysUntilExam(
  examDate: string | null | undefined,
  now: Date = new Date(),
): number | null {
  const exam = parseDay(examDate);
  if (exam === null) return null;

  const today = parseDay(kolkataDay(now));
  if (today === null) return null;

  const days = Math.round((exam - today) / 86_400_000);
  return days >= 0 ? days : null;
}

/** "2026-12-16" for the day it is in Kolkata at `now`. */
export function kolkataDay(now: Date): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** A `YYYY-MM-DD` day as UTC midnight milliseconds, or null if it is not one. */
function parseDay(value: string | null | undefined): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((value ?? '').trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  // Rejects 2027-02-31 and the like, which Date.UTC would roll forward.
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return ms;
}
