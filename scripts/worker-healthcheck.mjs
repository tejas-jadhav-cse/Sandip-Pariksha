// Docker health check for the worker (Phase 2 §G2.1, §G4.1).
//
// Healthy when the heartbeat the worker writes to Redis (lib/worker-health.ts,
// key `worker:heartbeat`, refreshed every 15 s, expiring after 60 s) exists.
// Plain ESM with ioredis, so it starts in well under a second.
import Redis from 'ioredis';

const redis = new Redis(process.env.REDIS_URL ?? 'redis://redis:6379', {
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  connectTimeout: 3000,
});

try {
  await redis.connect();
  const beat = await redis.get('worker:heartbeat');
  process.exitCode = beat ? 0 : 1;
} catch {
  process.exitCode = 1;
} finally {
  redis.disconnect();
}
