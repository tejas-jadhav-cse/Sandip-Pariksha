import {Worker} from 'bullmq';
import {loadDotEnv} from '../lib/load-dotenv';
import {getEnv} from '../lib/env';
import {createQueueConnection} from '../lib/redis';
import {logger} from '../lib/logger';
import {ALL_QUEUES, type QueueName} from './queues';

// Must run before getEnv(), which reads process.env lazily on first call.
loadDotEnv();
getEnv();

/**
 * BullMQ worker process (spec §4).
 *
 * M0 starts a worker per queue with a no-op processor so the process, its
 * Redis connection and its shutdown path are exercised from the first
 * `docker compose up`. Real processors are added with the features that need
 * them: imports in M3/M4/M5, PDF text in M4, slips in M3, auto-submit in M7,
 * analytics roll-ups in M10.
 */
const connection = createQueueConnection();

const workers = ALL_QUEUES.map(
  (name: QueueName) =>
    new Worker(
      name,
      async (job) => {
        logger.warn('worker.unhandled_job', {queue: name, jobId: job.id, jobName: job.name});
        throw new Error(`No processor registered for queue "${name}" yet`);
      },
      {connection, concurrency: 4},
    ),
);

for (const worker of workers) {
  worker.on('failed', (job, error) => {
    logger.error('worker.job_failed', {
      queue: worker.name,
      jobId: job?.id,
      error: error.message,
    });
  });
}

logger.info('worker.started', {queues: ALL_QUEUES});

async function shutdown(signal: string): Promise<void> {
  logger.info('worker.shutdown', {signal});
  await Promise.allSettled(workers.map((worker) => worker.close()));
  await connection.quit();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
