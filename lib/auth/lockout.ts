import type {User} from '@prisma/client';
import {prisma} from '../prisma';
import {getSetting} from '../settings';
import {getRedis} from '../redis';
import {logger} from '../logger';

/**
 * Sign-in throttling (spec §16: "rate limit login (5/15 min/user, 20/min/IP)").
 *
 * Two independent limits:
 *   per account  counted in Postgres (`failedLogins`, `lockedUntil`), because
 *                it must survive a restart and faculty need to see it.
 *   per IP       counted in Redis, because it is high-volume, short-lived and
 *                worthless after a minute.
 *
 * A locked account is never told apart from a wrong password in a way that
 * confirms the account exists — the message is the same shape either way.
 */

export interface LockState {
  isLocked: boolean;
  /** Whole minutes left, rounded up, for the message shown to the person. */
  minutesLeft: number;
}

export function lockState(user: Pick<User, 'lockedUntil'>): LockState {
  const until = user.lockedUntil?.getTime() ?? 0;
  const remaining = until - Date.now();
  if (remaining <= 0) return {isLocked: false, minutesLeft: 0};
  return {isLocked: true, minutesLeft: Math.ceil(remaining / 60_000)};
}

/**
 * Records a failed attempt. Returns the resulting lock state so the caller can
 * audit the moment the account crossed the line.
 */
export async function recordFailedLogin(
  user: Pick<User, 'id' | 'failedLogins' | 'lockedUntil'>,
): Promise<LockState & {justLocked: boolean}> {
  const limit = await getSetting('security.loginAttemptsBeforeLock');
  const minutes = await getSetting('security.loginLockMinutes');

  const failed = user.failedLogins + 1;
  const shouldLock = failed >= limit;
  const lockedUntil = shouldLock ? new Date(Date.now() + minutes * 60_000) : user.lockedUntil;

  await prisma.user.update({
    where: {id: user.id},
    data: {failedLogins: failed, lockedUntil},
  });

  return {
    isLocked: shouldLock,
    minutesLeft: shouldLock ? minutes : 0,
    justLocked: shouldLock,
  };
}

/** A good password clears the counter and any lock. */
export async function clearFailedLogins(userId: string): Promise<void> {
  await prisma.user.update({
    where: {id: userId},
    data: {failedLogins: 0, lockedUntil: null, lastLoginAt: new Date()},
  });
}

const IP_LIMIT = 20;
const IP_WINDOW_SECONDS = 60;

/**
 * Per-IP limit. Fails OPEN when Redis is unreachable: 300 students signing in
 * before a live exam must not be stopped by a cache outage, and the per-account
 * limit still holds.
 */
export async function ipLimitExceeded(ip: string | null | undefined): Promise<boolean> {
  if (!ip) return false;
  try {
    const redis = getRedis();
    const hits = await redis.incr(ipKey(ip));
    if (hits === 1) await redis.expire(ipKey(ip), IP_WINDOW_SECONDS);
    return hits > IP_LIMIT;
  } catch (error) {
    logger.warn('login.ip_limit_unavailable', {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

function ipKey(ip: string): string {
  return `login:ip:${ip}`;
}

/**
 * Forgets the per-IP count, for one address or for all of them.
 *
 * Two real uses. A whole computer lab can sit behind one address, and twenty
 * students signing in together would then throttle the rest of the class; a
 * teacher needs a way to clear it. And the end-to-end suite drives dozens of
 * sign-ins from a single address, so it clears the count the same way it
 * clears a locked account.
 */
export async function clearIpLimit(ip?: string): Promise<void> {
  try {
    const redis = getRedis();
    const keys = ip ? [ipKey(ip)] : await redis.keys(ipKey('*'));
    if (keys.length > 0) await redis.del(...keys);
  } catch (error) {
    logger.warn('login.ip_limit_unavailable', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
