import {getRedis} from '../redis';

/**
 * "Active users now" for the System page (Phase 2 §G4.3, D-135).
 *
 * Every signed-in request adds the user to a Redis sorted set with the time
 * as its score; the System page counts the members seen in the last five
 * minutes. One small write per request, never awaited by the page — a Redis
 * hiccup costs a number on the System page, not a student's page load.
 *
 * Sessions were the old proxy ("signed in during the last 15 minutes"), which
 * missed a student who signed in at 9 and was writing a paper at 11.
 */

const KEY = 'active:users';
export const ACTIVE_WINDOW_MS = 5 * 60 * 1000;
/** Members older than this are trimmed now and then, so the set stays small. */
const KEEP_MS = 60 * 60 * 1000;

let lastTrim = 0;

export function touchActive(userId: string, now = Date.now()): void {
  try {
    const redis = getRedis();
    void redis.zadd(KEY, now, userId).catch(() => undefined);
    if (now - lastTrim > 60_000) {
      lastTrim = now;
      void redis.zremrangebyscore(KEY, '-inf', now - KEEP_MS).catch(() => undefined);
    }
  } catch {
    // No Redis configured (a unit test, a one-off script): nothing to count.
  }
}

export async function countActive(now = Date.now()): Promise<number | null> {
  try {
    return await getRedis().zcount(KEY, now - ACTIVE_WINDOW_MS, '+inf');
  } catch {
    return null;
  }
}
