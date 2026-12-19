import {describe, expect, it} from 'vitest';
import {pickLiveCard} from '../../lib/analytics/live-card';

// 18 Dec 2026, 10:00 in Kolkata.
const now = new Date('2026-12-18T04:30:00Z');

const exam = (id: string, state: string, iso: string) => ({id, state, scheduledAt: new Date(iso)});

describe('pickLiveCard', () => {
  it('shows nothing when there is no exam', () => {
    expect(pickLiveCard([], now)).toBeNull();
  });

  it('puts a paper being written first, even when it was scheduled days ago', () => {
    const picked = pickLiveCard(
      [
        exam('today', 'LOBBY', '2026-12-18T05:30:00Z'),
        exam('writing', 'PAUSED', '2026-12-11T05:30:00Z'),
      ],
      now,
    );
    expect(picked).toEqual({exam: expect.objectContaining({id: 'writing'}), kind: 'now'});
  });

  it("does not call a lobby left open last week today's exam", () => {
    const picked = pickLiveCard(
      [
        exam('old-lobby', 'LOBBY', '2026-12-11T05:30:00Z'),
        exam('later', 'SCHEDULED', '2026-12-20T05:30:00Z'),
      ],
      now,
    );
    expect(picked?.exam.id).toBe('old-lobby');
    expect(picked?.kind).toBe('staleLobby');
  });

  it("prefers today's exam to a stale lobby, and an open lobby to a scheduled one", () => {
    const picked = pickLiveCard(
      [
        exam('old-lobby', 'LOBBY', '2026-12-11T05:30:00Z'),
        exam('today-early', 'SCHEDULED', '2026-12-18T03:30:00Z'),
        exam('today-lobby', 'LOBBY', '2026-12-18T08:30:00Z'),
      ],
      now,
    );
    expect(picked).toEqual({exam: expect.objectContaining({id: 'today-lobby'}), kind: 'today'});
  });

  it('reads the day in Kolkata, not UTC', () => {
    // 18 Dec 23:30 in Kolkata is still 18 Dec there, though it is 18:00 UTC.
    const lateToday = exam('late', 'SCHEDULED', '2026-12-18T18:00:00Z');
    // 19 Dec 00:30 in Kolkata is 18 Dec 19:00 UTC: tomorrow, not today.
    const tomorrow = exam('tomorrow', 'SCHEDULED', '2026-12-18T19:00:00Z');
    expect(pickLiveCard([tomorrow, lateToday], now)?.exam.id).toBe('late');
    expect(pickLiveCard([tomorrow], now)?.kind).toBe('next');
  });

  it('shows the next upcoming exam with nothing today', () => {
    const picked = pickLiveCard(
      [
        exam('far', 'SCHEDULED', '2026-12-30T05:30:00Z'),
        exam('near', 'SCHEDULED', '2026-12-21T05:30:00Z'),
      ],
      now,
    );
    expect(picked).toEqual({exam: expect.objectContaining({id: 'near'}), kind: 'next'});
  });

  it('falls back to the latest exam that was scheduled and never opened', () => {
    const picked = pickLiveCard(
      [
        exam('older', 'SCHEDULED', '2026-12-01T05:30:00Z'),
        exam('newer', 'SCHEDULED', '2026-12-15T05:30:00Z'),
      ],
      now,
    );
    expect(picked).toEqual({exam: expect.objectContaining({id: 'newer'}), kind: 'staleScheduled'});
  });
});
