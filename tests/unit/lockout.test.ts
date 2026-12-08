import {beforeEach, describe, expect, it, vi} from 'vitest';

/**
 * Sign-in throttling (spec §16: "rate limit login (5/15 min/user, 20/min/IP)").
 *
 * The per-IP half is measured here rather than end to end, because the e2e
 * workers all share one address and could never count to twenty cleanly. Redis
 * is faked so the count, the expiry and the fail-open path are exact.
 */

const redis = {
  incr: vi.fn<(key: string) => Promise<number>>(),
  expire: vi.fn<(key: string, seconds: number) => Promise<number>>(),
  keys: vi.fn<(pattern: string) => Promise<string[]>>(),
  del: vi.fn<(...keys: string[]) => Promise<number>>(),
};

vi.mock('../../lib/redis', () => ({getRedis: () => redis}));
vi.mock('../../lib/logger', () => ({logger: {warn: vi.fn(), info: vi.fn(), error: vi.fn()}}));

const {clearIpLimit, ipLimitExceeded, lockState} = await import('../../lib/auth/lockout');

beforeEach(() => {
  vi.clearAllMocks();
  redis.expire.mockResolvedValue(1);
  redis.del.mockResolvedValue(1);
  redis.keys.mockResolvedValue([]);
});

describe('ipLimitExceeded', () => {
  it('allows the first twenty attempts in a minute and refuses the twenty-first', async () => {
    for (const hits of [1, 2, 19, 20]) {
      redis.incr.mockResolvedValueOnce(hits);
      expect(await ipLimitExceeded('10.0.0.5')).toBe(false);
    }

    redis.incr.mockResolvedValueOnce(21);
    expect(await ipLimitExceeded('10.0.0.5')).toBe(true);
  });

  it('starts the one-minute window on the first attempt only', async () => {
    redis.incr.mockResolvedValueOnce(1);
    await ipLimitExceeded('10.0.0.5');
    expect(redis.expire).toHaveBeenCalledWith('login:ip:10.0.0.5', 60);

    redis.expire.mockClear();
    redis.incr.mockResolvedValueOnce(2);
    await ipLimitExceeded('10.0.0.5');
    expect(redis.expire).not.toHaveBeenCalled();
  });

  it('counts each address separately', async () => {
    redis.incr.mockResolvedValue(1);
    await ipLimitExceeded('10.0.0.5');
    await ipLimitExceeded('10.0.0.6');

    expect(redis.incr).toHaveBeenNthCalledWith(1, 'login:ip:10.0.0.5');
    expect(redis.incr).toHaveBeenNthCalledWith(2, 'login:ip:10.0.0.6');
  });

  it('does not throttle when the address is unknown', async () => {
    expect(await ipLimitExceeded(null)).toBe(false);
    expect(await ipLimitExceeded(undefined)).toBe(false);
    expect(redis.incr).not.toHaveBeenCalled();
  });

  it('fails open when Redis is down, so a cache outage cannot stop an exam', async () => {
    redis.incr.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    expect(await ipLimitExceeded('10.0.0.5')).toBe(false);
  });
});

describe('clearIpLimit', () => {
  it('clears one address', async () => {
    await clearIpLimit('10.0.0.5');
    expect(redis.del).toHaveBeenCalledWith('login:ip:10.0.0.5');
    expect(redis.keys).not.toHaveBeenCalled();
  });

  it('clears every address when none is named', async () => {
    redis.keys.mockResolvedValueOnce(['login:ip:10.0.0.5', 'login:ip:10.0.0.6']);
    await clearIpLimit();

    expect(redis.keys).toHaveBeenCalledWith('login:ip:*');
    expect(redis.del).toHaveBeenCalledWith('login:ip:10.0.0.5', 'login:ip:10.0.0.6');
  });

  it('does nothing when there is nothing to clear', async () => {
    await clearIpLimit();
    expect(redis.del).not.toHaveBeenCalled();
  });

  it('stays quiet when Redis is down', async () => {
    redis.keys.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(clearIpLimit()).resolves.toBeUndefined();
  });
});

describe('lockState', () => {
  it('reads an account with no lock as open', () => {
    expect(lockState({lockedUntil: null})).toEqual({isLocked: false, minutesLeft: 0});
  });

  it('reads a lock that has run out as open', () => {
    expect(lockState({lockedUntil: new Date(Date.now() - 1000)})).toEqual({
      isLocked: false,
      minutesLeft: 0,
    });
  });

  it('rounds the wait up, so "1 minute" never means "any second now"', () => {
    const state = lockState({lockedUntil: new Date(Date.now() + 61_000)});
    expect(state.isLocked).toBe(true);
    expect(state.minutesLeft).toBe(2);
  });
});
