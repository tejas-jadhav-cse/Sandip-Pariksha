import {describe, expect, it} from 'vitest';
import {cleanRequestId, createBudget, describeError} from '@/lib/server-errors';

describe('describing an error (Phase 2 §G4.5)', () => {
  it('keeps the message and stack of an Error', () => {
    const {message, stack} = describeError(new Error('database went away'));
    expect(message).toBe('database went away');
    expect(stack).toContain('database went away');
  });

  it('handles strings, objects and nothing at all', () => {
    expect(describeError('plain').message).toBe('plain');
    expect(describeError({code: 'P2002'}).message).toBe('{"code":"P2002"}');
    expect(describeError(undefined).message).toBe('Unknown error');
  });

  it('shortens long messages and masks secrets in them', () => {
    const {message} = describeError(new Error(`token=abc ${'x'.repeat(5000)}`));
    expect(message.length).toBe(1000);
    expect(message.startsWith('token=[redacted]')).toBe(true);
  });
});

describe('request IDs', () => {
  it("accepts Caddy's UUIDs and similar", () => {
    expect(cleanRequestId('5f0c2b9e-1c2d-4e5f-8a9b-0c1d2e3f4a5b')).toBe(
      '5f0c2b9e-1c2d-4e5f-8a9b-0c1d2e3f4a5b',
    );
    expect(cleanRequestId('job-12345')).toBe('job-12345');
  });

  it('refuses anything that could smuggle text into a log', () => {
    expect(cleanRequestId('abc\ndef ghi')).toBeNull();
    expect(cleanRequestId('short')).toBeNull();
    expect(cleanRequestId('x'.repeat(65))).toBeNull();
    expect(cleanRequestId(undefined)).toBeNull();
  });
});

describe('the write budget', () => {
  it('allows 30 a minute, counts the rest, and resets each minute', () => {
    const budget = createBudget(30, 60_000);
    const start = 1_000_000;
    for (let i = 0; i < 30; i += 1) expect(budget.take(start + i)).toBe(true);
    expect(budget.take(start + 31)).toBe(false);
    expect(budget.take(start + 32)).toBe(false);
    expect(budget.drainDropped()).toBe(2);
    expect(budget.drainDropped()).toBe(0);
    expect(budget.take(start + 60_000)).toBe(true);
  });
});

describe('expected refusals', () => {
  it('treats the "not allowed" page as an answer, not a fault', async () => {
    const {isExpectedError} = await import('@/lib/server-errors');
    const {ForbiddenError} = await import('@/lib/auth/current-user');
    expect(isExpectedError(new ForbiddenError('settings.manage'))).toBe(true);
    expect(isExpectedError(new Error('Not allowed'))).toBe(false);
    expect(isExpectedError('ForbiddenError')).toBe(false);
  });
});
