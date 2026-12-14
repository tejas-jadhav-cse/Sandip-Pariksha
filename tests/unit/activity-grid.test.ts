import {describe, expect, it} from 'vitest';
import {
  type DayCounts,
  addDays,
  buildGrid,
  kolkataDay,
  shade,
  streaks,
  weekday,
} from '@/lib/analytics/activity-grid';
import {partOfDay} from '@/lib/analytics/greeting';

const day = (practice: number, mock = 0): DayCounts => ({practice, mock, paper: 0, live: 0});

describe('activity map arithmetic (v2 §1.4)', () => {
  it('reads an instant as a Kolkata calendar day', () => {
    // 19:00 UTC on the 13th is 00:30 on the 14th in Kolkata.
    expect(kolkataDay(new Date('2026-12-13T19:00:00Z'))).toBe('2026-12-14');
    expect(kolkataDay(new Date('2026-12-13T18:00:00Z'))).toBe('2026-12-13');
  });

  it('moves days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(weekday('2026-12-14')).toBe(1); // a Monday
  });

  it('shades by the owner thresholds 0, 1, 2–3, 4–6, 7+', () => {
    expect([0, 1, 2, 3, 4, 6, 7, 40].map(shade)).toEqual([0, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('lays weeks out as columns ending in the week of today, Sunday first', () => {
    const grid = buildGrid('2026-12-14', 20, new Map([['2026-12-14', day(2, 1)]]));
    expect(grid.weeks).toHaveLength(20);
    expect(weekday(grid.firstDay)).toBe(0);

    const last = grid.weeks[19]!;
    expect(last[0]?.day).toBe('2026-12-13');
    expect(last[1]).toMatchObject({day: '2026-12-14', total: 3, shade: 2});
    // No square for the days after today.
    expect(last.slice(2).every((cell) => cell === null)).toBe(true);
    expect(grid.weeks.flat().filter(Boolean)).toHaveLength(19 * 7 + 2);
  });

  it('labels each month once, over its first column', () => {
    const grid = buildGrid('2026-12-14', 52, new Map());
    const months = grid.months.map((entry) => entry.month);
    // A year back from December starts in last December, so 12 can appear
    // twice — but never twice in a row.
    expect(months.every((month, index) => month !== months[index - 1])).toBe(true);
    expect(months.length).toBeLessThanOrEqual(13);
    expect(months.at(-1)).toBe(12);
  });

  it('keeps a streak alive through an empty today, and breaks it on an empty yesterday', () => {
    const active = new Set(['2026-12-11', '2026-12-12', '2026-12-13']);
    expect(streaks(active, '2026-12-14')).toEqual({current: 3, longest: 3});
    expect(streaks(new Set([...active, '2026-12-14']), '2026-12-14').current).toBe(4);
    expect(streaks(active, '2026-12-15').current).toBe(0);
  });

  it('finds the longest run anywhere in the window', () => {
    const active = new Set(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-12-14']);
    expect(streaks(active, '2026-12-14')).toEqual({current: 1, longest: 4});
  });
});

describe('greeting by the Kolkata clock (v2 §1.1)', () => {
  it('is morning before 12:00, afternoon until 17:00, evening after', () => {
    // Kolkata is UTC+5:30.
    expect(partOfDay(new Date('2026-12-14T06:29:00Z'))).toBe('morning'); // 11:59
    expect(partOfDay(new Date('2026-12-14T06:30:00Z'))).toBe('afternoon'); // 12:00
    expect(partOfDay(new Date('2026-12-14T11:29:00Z'))).toBe('afternoon'); // 16:59
    expect(partOfDay(new Date('2026-12-14T11:30:00Z'))).toBe('evening'); // 17:00
    expect(partOfDay(new Date('2026-12-13T22:00:00Z'))).toBe('morning'); // 03:30
  });
});
