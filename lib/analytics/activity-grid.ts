/**
 * The GitHub-style activity map's arithmetic (v2 §1.4) — pure, so it is
 * unit-tested without a database.
 *
 * Every date here is a calendar day in Asia/Kolkata written as `YYYY-MM-DD`.
 * A student who practises at 11:30 pm has practised that day, not the next
 * one in UTC, and keeping days as strings means no `Date` ever gets the
 * chance to slide across midnight on a server in another zone.
 */

export const ACTIVITY_ZONE = 'Asia/Kolkata';

/** What happened on one day. */
export interface DayCounts {
  practice: number;
  mock: number;
  paper: number;
  live: number;
}

export const EMPTY_DAY: DayCounts = {practice: 0, mock: 0, paper: 0, live: 0};

export function dayTotal(counts: DayCounts): number {
  return counts.practice + counts.mock + counts.paper + counts.live;
}

/** The calendar day an instant falls on, in Kolkata. */
export function kolkataDay(instant: Date): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ACTIVITY_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** `day` moved by `n` calendar days. Done in UTC, where no day is 23 hours long. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const moved = new Date(Date.UTC(y, m - 1, d + n));
  return moved.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(day: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Five shades, from the owner's thresholds: 0, 1, 2–3, 4–6, 7 or more.
 */
export function shade(total: number): 0 | 1 | 2 | 3 | 4 {
  if (total <= 0) return 0;
  if (total === 1) return 1;
  if (total <= 3) return 2;
  if (total <= 6) return 3;
  return 4;
}

export interface GridCell {
  day: string;
  counts: DayCounts;
  total: number;
  shade: 0 | 1 | 2 | 3 | 4;
}

export interface ActivityGrid {
  /** One column per week, oldest first; each has 7 slots, Sunday first. */
  weeks: (GridCell | null)[][];
  /** Where a month starts: the column and the month (1–12). */
  months: {column: number; month: number}[];
  firstDay: string;
  lastDay: string;
}

/**
 * Lays `weeks` weeks out as columns ending in the week that holds `today`.
 *
 * Days after today are null — there is no square for tomorrow. The first
 * column starts on a Sunday, so every row is one weekday.
 */
export function buildGrid(
  today: string,
  weeks: number,
  counts: ReadonlyMap<string, DayCounts>,
): ActivityGrid {
  const lastSunday = addDays(today, -weekday(today));
  const firstDay = addDays(lastSunday, -7 * (weeks - 1));

  const columns: (GridCell | null)[][] = [];
  const months: {column: number; month: number}[] = [];
  let lastMonth = -1;

  for (let column = 0; column < weeks; column += 1) {
    const slots: (GridCell | null)[] = [];
    for (let row = 0; row < 7; row += 1) {
      const day = addDays(firstDay, column * 7 + row);
      if (day > today) {
        slots.push(null);
        continue;
      }
      const dayCounts = counts.get(day) ?? EMPTY_DAY;
      const total = dayTotal(dayCounts);
      slots.push({day, counts: dayCounts, total, shade: shade(total)});
    }
    columns.push(slots);

    // A month label sits over the first column whose Sunday is in it.
    const month = Number(addDays(firstDay, column * 7).slice(5, 7));
    if (month !== lastMonth) {
      months.push({column, month});
      lastMonth = month;
    }
  }

  // A label over the very first column for a month that is mostly off the
  // left edge would collide with the next one; GitHub drops it too.
  if (months.length > 1 && months[1]!.column - months[0]!.column < 2) months.shift();

  return {weeks: columns, months, firstDay, lastDay: today};
}

export interface Streaks {
  /** Consecutive active days ending today, or yesterday if today is empty so far. */
  current: number;
  /** The longest run inside the days given. */
  longest: number;
}

/**
 * Today with nothing in it yet does not break a streak — the day is not
 * over. Yesterday empty does.
 */
export function streaks(active: ReadonlySet<string>, today: string): Streaks {
  let current = 0;
  let cursor = active.has(today) ? today : addDays(today, -1);
  while (active.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  let longest = 0;
  for (const day of active) {
    // Only count from the start of a run.
    if (active.has(addDays(day, -1))) continue;
    let length = 1;
    while (active.has(addDays(day, length))) length += 1;
    longest = Math.max(longest, length);
  }

  return {current, longest: Math.max(longest, current)};
}
