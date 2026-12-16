import {describe, expect, it} from 'vitest';
import {daysUntilExam, kolkataDay} from '../../lib/analytics/countdown';

describe('daysUntilExam', () => {
  // 16 Dec 2026, 10:00 in Kolkata.
  const morning = new Date('2026-12-16T04:30:00Z');

  it('shows nothing when no date is set', () => {
    expect(daysUntilExam('', morning)).toBeNull();
    expect(daysUntilExam(null, morning)).toBeNull();
    expect(daysUntilExam(undefined, morning)).toBeNull();
  });

  it('shows nothing for a date that does not parse', () => {
    expect(daysUntilExam('24-02-2027', morning)).toBeNull();
    expect(daysUntilExam('2027-02-31', morning)).toBeNull();
    expect(daysUntilExam('soon', morning)).toBeNull();
  });

  it('counts whole days to the exam', () => {
    expect(daysUntilExam('2027-02-22', morning)).toBe(68);
    expect(daysUntilExam('2026-12-17', morning)).toBe(1);
  });

  it('is zero on the exam day itself', () => {
    expect(daysUntilExam('2026-12-16', morning)).toBe(0);
  });

  it('shows nothing once the exam has gone by', () => {
    expect(daysUntilExam('2026-12-15', morning)).toBeNull();
  });

  it('counts by the calendar in Kolkata, not the server zone', () => {
    // 15 Dec 2026, 20:00 UTC is already 16 Dec, 01:30 in Kolkata.
    const lateUtc = new Date('2026-12-15T20:00:00Z');
    expect(kolkataDay(lateUtc)).toBe('2026-12-16');
    expect(daysUntilExam('2026-12-16', lateUtc)).toBe(0);
    expect(daysUntilExam('2026-12-15', lateUtc)).toBeNull();
  });
});
