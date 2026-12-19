import {describe, expect, it} from 'vitest';
import {
  type StoredEvent,
  clockView,
  countByType,
  numberFeed,
  visibleRows,
} from '../../lib/live/control-room';
import type {AttendanceRow} from '../../lib/live/protocol';

/**
 * The control room's clock and table (spec §12.3): what a teacher watching a
 * hall of three hundred reads, and how they find one student in it.
 */

const NOW = new Date('2026-12-19T10:00:00Z').getTime();
const at = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();

describe('the header clock', () => {
  it('counts down the time left, red under five minutes', () => {
    expect(clockView({state: 'LIVE', deadlineAt: at(3600), scheduledAt: at(-600), now: NOW})).toEqual(
      {kind: 'timeLeft', seconds: 3600, urgent: false},
    );
    expect(clockView({state: 'LIVE', deadlineAt: at(299), scheduledAt: at(-600), now: NOW})).toEqual(
      {kind: 'timeLeft', seconds: 299, urgent: true},
    );
    // Past the deadline it stops at zero rather than counting up.
    expect(clockView({state: 'LIVE', deadlineAt: at(-30), scheduledAt: at(-600), now: NOW})).toEqual(
      {kind: 'timeLeft', seconds: 0, urgent: true},
    );
  });

  it('counts down to the start, then says to start when ready instead of 00:00:00', () => {
    expect(clockView({state: 'LOBBY', deadlineAt: null, scheduledAt: at(90), now: NOW})).toEqual({
      kind: 'startsIn',
      seconds: 90,
    });
    expect(clockView({state: 'LOBBY', deadlineAt: null, scheduledAt: at(-1), now: NOW})).toEqual({
      kind: 'scheduledPassed',
    });
    expect(
      clockView({state: 'SCHEDULED', deadlineAt: null, scheduledAt: at(-86_400), now: NOW}),
    ).toEqual({kind: 'scheduledPassed'});
  });

  it('shows the clocks stopped while paused, and nothing once ended', () => {
    expect(clockView({state: 'PAUSED', deadlineAt: at(600), scheduledAt: at(-600), now: NOW})).toEqual(
      {kind: 'paused'},
    );
    expect(clockView({state: 'ENDED', deadlineAt: at(-60), scheduledAt: at(-600), now: NOW})).toBeNull();
  });
});

function row(name: string, prn: string, extra: Partial<AttendanceRow> = {}): AttendanceRow {
  return {
    userId: prn,
    name,
    prn,
    division: 'A',
    status: 'WRITING',
    joinedAt: at(-600),
    lastSeenAt: at(-5),
    device: null,
    fullscreen: true,
    answered: 10,
    total: 40,
    warnings: 0,
    attemptId: `attempt-${prn}`,
    extraSeconds: 0,
    ...extra,
  };
}

const hall = [
  row('Isha Kulkarni', '2026SUJC02234', {answered: 30, warnings: 1}),
  row('Aarav Patil', '2026SUJC01234', {status: 'DISCONNECTED', answered: 5}),
  row('Meera Joshi', '2026SUJC01299', {status: 'ABSENT', answered: 0}),
  row('Rohan Shinde', '2026SUJC01300', {status: 'SUBMITTED', answered: 40}),
];

describe('finding a student in the table', () => {
  it('searches by name or PRN, in any case', () => {
    const names = (query: string) =>
      visibleRows(hall, {filter: 'all', query, sort: null}).map((entry) => entry.name);
    expect(names('isha')).toEqual(['Isha Kulkarni']);
    expect(names('01234')).toEqual(['Aarav Patil']);
    expect(names('sujc02')).toEqual(['Isha Kulkarni']);
    expect(names('nobody')).toEqual([]);
  });

  it('keeps the phase filters', () => {
    const names = (filter: 'present' | 'absent' | 'attention') =>
      visibleRows(hall, {filter, query: '', sort: null}).map((entry) => entry.name);
    expect(names('absent')).toEqual(['Meera Joshi']);
    expect(names('present')).not.toContain('Meera Joshi');
    // Warnings and a dropped connection need a teacher; a handed-in paper does not.
    expect(names('attention')).toEqual(['Aarav Patil', 'Isha Kulkarni']);
  });

  it('sorts by name by default, and by status, warnings or progress on request', () => {
    const order = (key: 'status' | 'warnings' | 'progress' | 'name', direction = 'ascending') =>
      visibleRows(hall, {
        filter: 'all',
        query: '',
        sort: {key, direction: direction as 'ascending' | 'descending'},
      }).map((entry) => entry.name.split(' ')[0]);

    expect(visibleRows(hall, {filter: 'all', query: '', sort: null}).map((e) => e.name)).toEqual([
      'Aarav Patil',
      'Isha Kulkarni',
      'Meera Joshi',
      'Rohan Shinde',
    ]);
    // Trouble first: dropped, then writing, then done, then never came.
    expect(order('status')).toEqual(['Aarav', 'Isha', 'Rohan', 'Meera']);
    expect(order('warnings', 'descending')[0]).toBe('Isha');
    expect(order('progress', 'descending')).toEqual(['Rohan', 'Isha', 'Aarav', 'Meera']);
  });
});

describe('the integrity feed after a reload', () => {
  const event = (attemptId: string, seconds: number, countsAsWarning: boolean): StoredEvent => ({
    attemptId,
    userId: `user-${attemptId}`,
    name: attemptId,
    prn: attemptId,
    type: countsAsWarning ? 'FULLSCREEN_EXIT' : 'COPY',
    at: new Date(NOW + seconds * 1000),
    countsAsWarning,
  });

  it('numbers each warning as the teacher saw it live, newest first', () => {
    const feed = numberFeed(
      [
        event('a', 30, true),
        event('a', 10, true),
        event('b', 20, false),
        event('a', 40, false),
        event('b', 50, true),
      ],
      50,
    );
    expect(feed.map((item) => [item.name, item.warnings])).toEqual([
      ['b', 1],
      ['a', 2],
      ['a', 2],
      ['b', 0],
      ['a', 1],
    ]);
  });

  it('keeps only the newest lines', () => {
    const feed = numberFeed([event('a', 1, true), event('a', 2, true), event('a', 3, true)], 2);
    expect(feed.map((item) => item.warnings)).toEqual([3, 2]);
  });

  it('summarises an exam’s events by type', () => {
    const summary = countByType([
      {type: 'TAB_SWITCH', countsAsWarning: true, prn: '1'},
      {type: 'TAB_SWITCH', countsAsWarning: true, prn: '2'},
      {type: 'COPY', countsAsWarning: false, prn: '1'},
    ]);
    expect(summary).toEqual({
      byType: [
        {type: 'TAB_SWITCH', count: 2},
        {type: 'COPY', count: 1},
      ],
      students: 2,
      warnings: 2,
    });
  });
});
