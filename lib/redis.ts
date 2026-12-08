import Redis, {type RedisOptions} from 'ioredis';
import {getEnv} from './env';

/**
 * Shared Redis connection for caching and live-exam state.
 *
 * BullMQ and the Socket.IO redis adapter each need their OWN connection
 * (BullMQ requires `maxRetriesPerRequest: null`, the adapter needs duplicates
 * for pub and sub), so they call `createRedisConnection()` instead of reusing
 * this one.
 */
const globalForRedis = globalThis as unknown as {redis?: Redis};

export function createRedisConnection(options: RedisOptions = {}): Redis {
  return new Redis(getEnv().REDIS_URL, {
    lazyConnect: false,
    enableReadyCheck: true,
    ...options,
  });
}

export function getRedis(): Redis {
  if (!globalForRedis.redis) {
    globalForRedis.redis = createRedisConnection();
  }
  return globalForRedis.redis;
}

/** Connection options BullMQ requires (blocking commands must not time out). */
export function createQueueConnection(): Redis {
  return createRedisConnection({maxRetriesPerRequest: null});
}

export async function pingRedis(): Promise<boolean> {
  try {
    return (await getRedis().ping()) === 'PONG';
  } catch {
    return false;
  }
}
