import {beforeEach, describe, expect, it, vi} from 'vitest';
import type * as SettingsModule from '../../lib/settings';
import {SETTING_DEFAULTS} from '../../lib/settings';

/**
 * Sign-in throttling (spec §16, as amended by DECISIONS.md D-25).
 *
 * The per-address half is measured here rather than end to end, because the
 * e2e workers share one address and could never count cleanly. Redis and the
 * settings store are faked so the count, the expiry, the exemptions and the
 * fail-open path are all exact.
 */

const redis = {
  incr: vi.fn<(key: string) => Promise<number>>(),
  expire: vi.fn<(key: string, seconds: number) => Promise<number>>(),
  keys: vi.fn<(pattern: string) => Promise<string[]>>(),
  del: vi.fn<(...keys: string[]) => Promise<number>>(),
};

const settings: Record<string, unknown> = {};

vi.mock('../../lib/redis', () => ({getRedis: () => redis}));
vi.mock('../../lib/logger', () => ({logger: {warn: vi.fn(), info: vi.fn(), error: vi.fn()}}));
vi.mock('../../lib/settings', async (importOriginal) => {
  const original = await importOriginal<typeof SettingsModule>();
  return {
    ...original,
    getSetting: (key: string) => Promise.resolve(settings[key]),
  };
});

const {clearIpLimit, ipLimitExceeded, lockState} = await import('../../lib/auth/lockout');

beforeEach(() => {
  vi.clearAllMocks();
  redis.expire.mockResolvedValue(1);
  redis.del.mockResolvedValue(1);
  redis.keys.mockResolvedValue([]);
  Object.assign(settings, SETTING_DEFAULTS);
});

describe('the default per-address limit', () => {
  it('is high enough for a whole class behind one address', () => {
    // A live exam is up to 300 students (spec §15), each of whom may fumble a
    // slip password once or twice. 20 a minute, as spec §16 first wrote it,
    // would lock the room out before the paper started.
    expect(SETTING_DEFAULTS['security.loginAttemptsPerMinutePerIp']).toBeGreaterThanOrEqual(600);
  });

  it('trusts no network until a super admin names one', () => {
    expect(SETTING_DEFAULTS['security.trustedNetworks']).toEqual([]);
  });

  it('leaves the per-account lock at the spec figures', () => {
    expect(SETTING_DEFAULTS['security.loginAttemptsBeforeLock']).toBe(5);
    expect(SETTING_DEFAULTS['security.loginLockMinutes']).toBe(15);
  });
});

describe('ipLimitExceeded', () => {
  it('allows attempts up to the configured limit and refuses the one after', async () => {
    settings['security.loginAttemptsPerMinutePerIp'] = 600;

    for (const hits of [1, 2, 599, 600]) {
      redis.incr.mockResolvedValueOnce(hits);
      expect(await ipLimitExceeded('198.51.100.7')).toBe(false);
    }

    redis.incr.mockResolvedValueOnce(601);
    expect(await ipLimitExceeded('198.51.100.7')).toBe(true);
  });

  it('follows the setting when a super admin changes it', async () => {
    settings['security.loginAttemptsPerMinutePerIp'] = 5;

    redis.incr.mockResolvedValueOnce(5);
    expect(await ipLimitExceeded('198.51.100.7')).toBe(false);
    redis.incr.mockResolvedValueOnce(6);
    expect(await ipLimitExceeded('198.51.100.7')).toBe(true);
  });

  it('is switched off entirely by a limit of zero', async () => {
    settings['security.loginAttemptsPerMinutePerIp'] = 0;

    expect(await ipLimitExceeded('198.51.100.7')).toBe(false);
    expect(redis.incr).not.toHaveBeenCalled();
  });

  it('never counts an address inside a trusted network', async () => {
    settings['security.loginAttemptsPerMinutePerIp'] = 1;
    settings['security.trustedNetworks'] = ['203.0.113.0/24'];

    // The college lab, arriving through its own public range.
    expect(await ipLimitExceeded('203.0.113.42')).toBe(false);
    expect(await ipLimitExceeded('::ffff:203.0.113.42')).toBe(false);
    expect(redis.incr).not.toHaveBeenCalled();

    // Anywhere else is still counted.
    redis.incr.mockResolvedValueOnce(2);
    expect(await ipLimitExceeded('198.51.100.7')).toBe(true);
  });

  it('starts the one-minute window on the first attempt only', async () => {
    redis.incr.mockResolvedValueOnce(1);
    await ipLimitExceeded('198.51.100.7');
    expect(redis.expire).toHaveBeenCalledWith('login:ip:198.51.100.7', 60);

    redis.expire.mockClear();
    redis.incr.mockResolvedValueOnce(2);
    await ipLimitExceeded('198.51.100.7');
    expect(redis.expire).not.toHaveBeenCalled();
  });

  it('counts each address separately', async () => {
    redis.incr.mockResolvedValue(1);
    await ipLimitExceeded('198.51.100.7');
    await ipLimitExceeded('198.51.100.8');

    expect(redis.incr).toHaveBeenNthCalledWith(1, 'login:ip:198.51.100.7');
    expect(redis.incr).toHaveBeenNthCalledWith(2, 'login:ip:198.51.100.8');
  });

  it('does not throttle when the address is unknown', async () => {
    expect(await ipLimitExceeded(null)).toBe(false);
    expect(await ipLimitExceeded(undefined)).toBe(false);
    expect(redis.incr).not.toHaveBeenCalled();
  });

  it('fails open when Redis is down, so a cache outage cannot stop an exam', async () => {
    redis.incr.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    expect(await ipLimitExceeded('198.51.100.7')).toBe(false);
  });
});

describe('clearIpLimit', () => {
  it('clears one address', async () => {
    await clearIpLimit('198.51.100.7');
    expect(redis.del).toHaveBeenCalledWith('login:ip:198.51.100.7');
    expect(redis.keys).not.toHaveBeenCalled();
  });

  it('clears every address when none is named', async () => {
    redis.keys.mockResolvedValueOnce(['login:ip:198.51.100.7', 'login:ip:198.51.100.8']);
    await clearIpLimit();

    expect(redis.keys).toHaveBeenCalledWith('login:ip:*');
    expect(redis.del).toHaveBeenCalledWith('login:ip:198.51.100.7', 'login:ip:198.51.100.8');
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
