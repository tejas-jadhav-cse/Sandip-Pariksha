import {getRedis} from './redis';
import {logger} from './logger';

/**
 * A fixed-window counter, for the small writes a page makes on its own.
 *
 * Sign-in has its own limiter in the database because a lock has to survive a
 * restart and be visible to a teacher. This is the other kind: a student
 * clicking a control can legitimately happen thirty times in a minute, and
 * the only thing worth stopping is a script holding the key down. Redis is
 * right for that — it expires by itself and costs one round trip.
 *
 * It **fails open**. Losing a click because Redis blinked is a worse outcome
 * than a few extra writes, and nothing here protects anything but load.
 */
export async function withinRate(
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  try {
    const redis = getRedis();
    const key = `rate:${bucket}`;
    const used = await redis.incr(key);
    if (used === 1) await redis.expire(key, windowSeconds);
    return used <= limit;
  } catch (error) {
    logger.warn('rate_limit.unavailable', {bucket, error: String(error)});
    return true;
  }
}

/**
 * The same counter, split in two for callers that only count failures
 * (v2 §5: wrong join codes). `overRate` reads without counting; `countRate`
 * counts. Both fail open, like `withinRate`.
 */
export async function overRate(bucket: string, limit: number): Promise<boolean> {
  try {
    const used = Number((await getRedis().get(`rate:${bucket}`)) ?? 0);
    return used >= limit;
  } catch (error) {
    logger.warn('rate_limit.unavailable', {bucket, error: String(error)});
    return false;
  }
}

export async function countRate(bucket: string, windowSeconds: number): Promise<void> {
  try {
    const redis = getRedis();
    const key = `rate:${bucket}`;
    const used = await redis.incr(key);
    if (used === 1) await redis.expire(key, windowSeconds);
  } catch (error) {
    logger.warn('rate_limit.unavailable', {bucket, error: String(error)});
  }
}
