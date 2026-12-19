import {describe, expect, it} from 'vitest';
import {
  type LiveStateName,
  editRefusal,
  groupLiveExams,
  groupOf,
  liveAlert,
} from '../../lib/live/list';

/**
 * The live-exam list (spec §12.3): what is running, what is next, what is
 * over — and which of them has gone stale without anybody noticing.
 */

const NOW = new Date('2026-12-19T10:00:00+05:30');
const hours = (n: number) => new Date(NOW.getTime() + n * 3600_000);
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

function row(state: LiveStateName, scheduledAt: Date, extra: Partial<Parameters<typeof liveAlert>[0]> = {}) {
  return {state, scheduledAt, deadlineAt: null, lobbySince: null, ...extra};
}

describe('grouping', () => {
  it('puts lobbies with the running exams, drafts with the scheduled', () => {
    expect(groupOf('LOBBY')).toBe('now');
    expect(groupOf('LIVE')).toBe('now');
    expect(groupOf('PAUSED')).toBe('now');
    expect(groupOf('SCHEDULED')).toBe('upcoming');
    expect(groupOf('DRAFT')).toBe('upcoming');
    expect(groupOf('ENDED')).toBe('ended');
  });

  it('orders upcoming soonest first and ended latest first', () => {
    const groups = groupLiveExams([
      {id: 'a', state: 'SCHEDULED' as const, scheduledAt: hours(48)},
      {id: 'b', state: 'SCHEDULED' as const, scheduledAt: hours(2)},
      {id: 'c', state: 'ENDED' as const, scheduledAt: hours(-72)},
      {id: 'd', state: 'ENDED' as const, scheduledAt: hours(-3)},
      {id: 'e', state: 'LIVE' as const, scheduledAt: hours(-1)},
    ]);
    expect(groups.upcoming.map((exam) => exam.id)).toEqual(['b', 'a']);
    expect(groups.ended.map((exam) => exam.id)).toEqual(['d', 'c']);
    expect(groups.now.map((exam) => exam.id)).toEqual(['e']);
  });
});

describe('stale states', () => {
  it('flags a scheduled exam whose time has gone by', () => {
    expect(liveAlert(row('SCHEDULED', hours(-50)), NOW)).toEqual({
      kind: 'scheduledPassed',
      since: hours(-50),
    });
    expect(liveAlert(row('SCHEDULED', hours(1)), NOW)).toBeNull();
  });

  it('flags a lobby left open for hours, from when the first student came in', () => {
    const opened = hours(-24 * 8);
    expect(liveAlert(row('LOBBY', hours(-24 * 8), {lobbySince: opened}), NOW)).toEqual({
      kind: 'lobbyStale',
      since: opened,
    });
    // A lobby opened twenty minutes early for a 10:15 start is just a lobby.
    expect(liveAlert(row('LOBBY', minutes(15), {lobbySince: minutes(-20)}), NOW)).toBeNull();
  });

  it('flags a running exam whose time ran out and nobody ended', () => {
    expect(liveAlert(row('LIVE', hours(-4), {deadlineAt: hours(-1)}), NOW)).toEqual({
      kind: 'deadlinePassed',
      since: hours(-1),
    });
    // A minute past is the clock catching up, not a forgotten exam.
    expect(liveAlert(row('LIVE', hours(-3), {deadlineAt: minutes(-1)}), NOW)).toBeNull();
    expect(liveAlert(row('ENDED', hours(-30)), NOW)).toBeNull();
  });
});

describe('what may still be changed', () => {
  it('lets a scheduled exam or a draft be edited and deleted', () => {
    expect(editRefusal('SCHEDULED', null, NOW)).toBeNull();
    expect(editRefusal('DRAFT', null, NOW)).toBeNull();
  });

  it('lets an empty lobby be rescheduled, but not one with students in it', () => {
    expect(editRefusal('LOBBY', hours(-24), NOW)).toBeNull();
    expect(editRefusal('LOBBY', null, NOW)).toBeNull();
    expect(editRefusal('LOBBY', minutes(-1), NOW)).toBe('lobby-busy');
  });

  it('never touches an exam that has started or ended', () => {
    expect(editRefusal('LIVE', null, NOW)).toBe('running');
    expect(editRefusal('PAUSED', null, NOW)).toBe('running');
    expect(editRefusal('ENDED', null, NOW)).toBe('ended');
  });
});
