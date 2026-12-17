import {describe, expect, it} from 'vitest';
import {assessBackup} from '../../lib/backup-status';

/** Phase 2 §G3.4: red when a backup failed or is older than 26 hours. */

const now = new Date('2026-12-18T10:00:00Z');
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();

describe('backup assessment', () => {
  it('is never when nothing has run', () => {
    expect(assessBackup({lastSuccessAt: null, lastRun: null}, now)).toEqual({
      state: 'never',
      ok: false,
      ageHours: null,
    });
  });

  it('is ok after last night', () => {
    const result = assessBackup(
      {lastSuccessAt: hoursAgo(8), lastRun: {at: hoursAgo(8), ok: true}},
      now,
    );
    expect(result.state).toBe('ok');
    expect(result.ageHours).toBeCloseTo(8);
  });

  it('is stale after 26 hours', () => {
    expect(
      assessBackup({lastSuccessAt: hoursAgo(26.5), lastRun: {at: hoursAgo(26.5), ok: true}}, now)
        .state,
    ).toBe('stale');
    expect(
      assessBackup({lastSuccessAt: hoursAgo(25.5), lastRun: {at: hoursAgo(25.5), ok: true}}, now)
        .state,
    ).toBe('ok');
  });

  it('is failed when the newest run failed, even with a recent success', () => {
    expect(
      assessBackup({lastSuccessAt: hoursAgo(20), lastRun: {at: hoursAgo(1), ok: false}}, now).state,
    ).toBe('failed');
  });

  it('is failed when the only run failed', () => {
    expect(assessBackup({lastSuccessAt: null, lastRun: {at: hoursAgo(1), ok: false}}, now)).toEqual({
      state: 'failed',
      ok: false,
      ageHours: null,
    });
  });
});
