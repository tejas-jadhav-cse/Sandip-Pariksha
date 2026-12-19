import {describe, expect, it} from 'vitest';
import {
  NO_FILTERS,
  type RollStudent,
  asRollStatus,
  filterRoll,
  hasFilters,
  hiddenSelected,
  pageOf,
  rollStatus,
  sortRoll,
} from '../../lib/students/roll';

const NOW = Date.parse('2026-12-19T06:00:00Z');
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

function student(id: string, overrides: Partial<RollStudent> = {}): RollStudent {
  return {
    userId: id,
    prn: `2026SUJC0${id}`,
    fullName: `Student ${id}`,
    division: 'A',
    batchIds: [],
    lastLoginAt: daysAgo(1),
    status: 'ACTIVE',
    isLocked: false,
    ...overrides,
  };
}

describe('rollStatus', () => {
  it('reads blocked before locked before anything else', () => {
    expect(rollStatus(student('1', {status: 'BLOCKED', isLocked: true}), NOW)).toBe('blocked');
    expect(rollStatus(student('1', {isLocked: true, lastLoginAt: null}), NOW)).toBe('locked');
  });

  it('calls a student who never signed in new, and a quiet one inactive', () => {
    expect(rollStatus(student('1', {lastLoginAt: null}), NOW)).toBe('new');
    expect(rollStatus(student('1', {lastLoginAt: daysAgo(8)}), NOW)).toBe('inactive');
    expect(rollStatus(student('1', {lastLoginAt: daysAgo(7)}), NOW)).toBe('active');
  });
});

describe('filterRoll', () => {
  const roll = [
    student('1', {fullName: 'Aarav Patil', division: 'A', batchIds: ['b1']}),
    student('2', {fullName: 'Isha Kulkarni', division: 'B', batchIds: ['b2'], lastLoginAt: null}),
    student('3', {fullName: 'Rohan Shinde', division: 'A', batchIds: ['b1', 'b2'], isLocked: true}),
    student('4', {fullName: 'Meera Joshi', division: 'B', status: 'BLOCKED'}),
  ];
  const ids = (rows: RollStudent[]) => rows.map((row) => row.userId);

  it('keeps everybody with no filter', () => {
    expect(ids(filterRoll(roll, NO_FILTERS, NOW))).toEqual(['1', '2', '3', '4']);
    expect(hasFilters(NO_FILTERS)).toBe(false);
  });

  it('searches the name and the PRN', () => {
    expect(ids(filterRoll(roll, {...NO_FILTERS, search: 'kulk'}, NOW))).toEqual(['2']);
    expect(ids(filterRoll(roll, {...NO_FILTERS, search: '2026SUJC03'}, NOW))).toEqual(['3']);
  });

  it('filters by division, batch and status together', () => {
    expect(ids(filterRoll(roll, {...NO_FILTERS, batchId: 'b2'}, NOW))).toEqual(['2', '3']);
    expect(ids(filterRoll(roll, {...NO_FILTERS, batchId: 'b1', division: 'A'}, NOW))).toEqual([
      '1',
      '3',
    ]);
    expect(ids(filterRoll(roll, {...NO_FILTERS, status: 'new'}, NOW))).toEqual(['2']);
    expect(ids(filterRoll(roll, {...NO_FILTERS, status: 'locked'}, NOW))).toEqual(['3']);
    expect(ids(filterRoll(roll, {...NO_FILTERS, status: 'blocked'}, NOW))).toEqual(['4']);
    expect(hasFilters({...NO_FILTERS, status: 'blocked'})).toBe(true);
  });
});

describe('sortRoll', () => {
  const roll = [
    student('1', {fullName: 'Zoya', prn: 'P3', lastLoginAt: daysAgo(3)}),
    student('2', {fullName: 'aarav', prn: 'P1', lastLoginAt: null}),
    student('3', {fullName: 'Meera', prn: 'P2', lastLoginAt: daysAgo(1)}),
  ];
  const names = (rows: RollStudent[]) => rows.map((row) => row.fullName);

  it('keeps the server order when nothing is chosen', () => {
    expect(names(sortRoll(roll, null))).toEqual(['Zoya', 'aarav', 'Meera']);
  });

  it('sorts names and PRNs without caring about case', () => {
    expect(names(sortRoll(roll, {sortKey: 'fullName', direction: 'ascending'}))).toEqual([
      'aarav',
      'Meera',
      'Zoya',
    ]);
    expect(names(sortRoll(roll, {sortKey: 'prn', direction: 'descending'}))).toEqual([
      'Zoya',
      'Meera',
      'aarav',
    ]);
  });

  it('puts the never-signed-in first when sorting by least recently active', () => {
    expect(names(sortRoll(roll, {sortKey: 'lastLoginAt', direction: 'ascending'}))).toEqual([
      'aarav',
      'Zoya',
      'Meera',
    ]);
    expect(names(sortRoll(roll, {sortKey: 'lastLoginAt', direction: 'descending'}))).toEqual([
      'Meera',
      'Zoya',
      'aarav',
    ]);
  });
});

describe('pageOf', () => {
  const rows = Array.from({length: 120}, (_, index) => index);

  it('cuts one page and counts the pages', () => {
    expect(pageOf(rows, 1, 50)).toMatchObject({page: 1, pages: 3});
    expect(pageOf(rows, 3, 50).rows).toEqual(rows.slice(100));
  });

  it('shows the last page for a page past the end, and the first for nonsense', () => {
    expect(pageOf(rows, 9, 50).page).toBe(3);
    expect(pageOf(rows, 0, 50).page).toBe(1);
    expect(pageOf([], 4, 50)).toEqual({rows: [], page: 1, pages: 1});
  });
});

describe('hiddenSelected', () => {
  it('counts the selected students the filters are hiding', () => {
    const selected = new Set(['1', '2', '3']);
    expect(hiddenSelected(selected, [{userId: '1'}, {userId: '9'}])).toBe(2);
    expect(hiddenSelected(new Set(), [{userId: '1'}])).toBe(0);
  });
});

describe('asRollStatus', () => {
  it('takes only a real status from the URL', () => {
    expect(asRollStatus('inactive')).toBe('inactive');
    expect(asRollStatus('ACTIVE')).toBeNull();
    expect(asRollStatus(null)).toBeNull();
  });
});
