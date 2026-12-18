import {type Job, Worker} from 'bullmq';
import {loadDotEnv} from '../lib/load-dotenv';
import {getEnv} from '../lib/env';
import {createQueueConnection} from '../lib/redis';
import {logger} from '../lib/logger';
import type {ExamDeadlineJob} from '../lib/attempts/queue';
import type {RoadmapIngestJob} from '../lib/roadmaps/queue';
import {SWEEP_EVERY_MS, sweepExpiredAttempts} from '../lib/attempts/sweep';
import {runRetention} from '../lib/retention';
import {HEARTBEAT_EVERY_MS, writeHeartbeat} from '../lib/worker-health';
import {WATCH_EVERY_MS, runResourceWatch} from '../lib/health/resources';
import {recordServerError} from '../lib/server-errors';
import {ALL_QUEUES, QUEUE, type QueueName} from './queues';
import {processExamDeadline} from './processors/exam-deadline';
import {processRoadmapIngest} from './processors/roadmap-ingest';

// Must run before getEnv(), which reads process.env lazily on first call.
loadDotEnv();
// Production sets it per container; a developer's process gets its own name in the log too.
process.env.SERVICE_ROLE ??= 'worker';
getEnv();

/**
 * BullMQ worker process (spec §4).
 *
 * A worker per queue. A queue with no processor yet still gets one, with a
 * handler that fails loudly: a job quietly sitting in a queue nobody consumes
 * is far harder to notice than a job that errors. Processors arrive with the
 * features that need them — auto-submit in M7, analytics
 * roll-ups in M10.
 */
const connection = createQueueConnection();

type Processor = (job: Job) => Promise<void>;

const PROCESSORS: Partial<Record<QueueName, Processor>> = {
  [QUEUE.EXAM_DEADLINE]: (job) => processExamDeadline(job as Job<ExamDeadlineJob>),
  [QUEUE.ROADMAP_INGEST]: (job) => processRoadmapIngest(job as Job<RoadmapIngestJob>),
};

/**
 * How many of each job may run at once.
 *
 * Four is right for the queues that mostly wait on the database. It is wrong
 * for a roadmap ingest: each one opens a browser on a page several thousand
 * pixels tall, and four of those at once would use several gigabytes to do,
 * in parallel, work that takes seconds in series.
 */
const CONCURRENCY: Partial<Record<QueueName, number>> = {
  [QUEUE.ROADMAP_INGEST]: 1,
};

/**
 * Jobs per queue at once, except roadmap ingest (one Chromium at a time).
 * WORKER_CONCURRENCY sets it; production uses 4: its jobs wait on the database, not the CPU
 * (docs/deploy/tuning.md).
 */
const DEFAULT_CONCURRENCY = Math.max(1, Number(process.env.WORKER_CONCURRENCY) || 4);

const workers = ALL_QUEUES.map((name: QueueName) => {
  const processor: Processor =
    PROCESSORS[name] ??
    (async (job) => {
      logger.warn('worker.unhandled_job', {queue: name, jobId: job.id, jobName: job.name});
      throw new Error(`No processor registered for queue "${name}" yet`);
    });

  return new Worker(name, processor, {
    connection,
    concurrency: CONCURRENCY[name] ?? DEFAULT_CONCURRENCY,
  });
});

for (const worker of workers) {
  worker.on('failed', (job, error) => {
    logger.error('worker.job_failed', {
      queue: worker.name,
      jobId: job?.id,
      error: error.message,
    });
    // On the System page too (G4.5): a job that threw is an unhandled error.
    void recordServerError({
      service: 'worker',
      route: `job:${worker.name}${job?.name ? `/${job.name}` : ''}`,
      requestId: job?.id ? `job-${job.id}` : null,
      error,
    });
  });
}

/**
 * The sweep and the heartbeat (spec §10.2, §16).
 *
 * Plain intervals rather than repeatable BullMQ jobs, and on purpose: both of
 * these exist to cover the case where the queue itself has let something
 * through, so building them on the queue would give them the same single
 * point of failure. Two workers both sweeping costs one extra query a minute
 * and submits nothing twice — `finishAttempt` refuses an attempt that is not
 * in progress.
 */
const sweep = setInterval(() => {
  void sweepExpiredAttempts().catch((error: unknown) => {
    logger.error('worker.sweep_failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  });
}, SWEEP_EVERY_MS);

/**
 * Retention (v2 §7): once a day, prune anti-cheating events and audit rows
 * past their periods. An interval like the sweep: missing a day costs
 * nothing, and the next run catches up.
 */
const RETENTION_EVERY_MS = 24 * 3600 * 1000;
const retention = setInterval(() => {
  void runRetention().catch((error: unknown) => {
    logger.error('worker.retention_failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  });
}, RETENTION_EVERY_MS);
// The first run a few minutes after start, not during it.
const firstRetention = setTimeout(() => void runRetention().catch(() => undefined), 5 * 60_000);

/**
 * The resource watch (Phase 2 §G4.3): disk, memory, database and file sizes
 * every 15 minutes, written where the System page and the backup container's
 * healthchecks.io relay read them. An interval for the same reason as the
 * sweep; a missed run is caught by the relay, whose ping then stops.
 */
const watch = setInterval(() => {
  void runResourceWatch().catch((error: unknown) => {
    void recordServerError({service: 'worker', route: 'interval:resource-watch', error});
  });
}, WATCH_EVERY_MS);
// The first a short while after start, so a restart shows on the page soon.
const firstWatch = setTimeout(() => void runResourceWatch().catch(() => undefined), 30_000);

const beat = setInterval(() => {
  void writeHeartbeat({at: new Date().toISOString(), pid: process.pid, queues: [...ALL_QUEUES]});
}, HEARTBEAT_EVERY_MS);

// One of each at once, so a restarted worker is visible immediately and a
// paper that expired while it was down does not wait a minute to close.
void writeHeartbeat({at: new Date().toISOString(), pid: process.pid, queues: [...ALL_QUEUES]});
void sweepExpiredAttempts().catch(() => undefined);

logger.info('worker.started', {queues: ALL_QUEUES});

async function shutdown(signal: string): Promise<void> {
  logger.info('worker.shutdown', {signal});
  clearInterval(sweep);
  clearInterval(beat);
  clearInterval(retention);
  clearTimeout(firstRetention);
  clearInterval(watch);
  clearTimeout(firstWatch);
  await Promise.allSettled(workers.map((worker) => worker.close()));
  await connection.quit();
  process.exit(0);
}

// A stray rejection costs that one piece of work, not every queue (G4.5).
process.on('unhandledRejection', (reason: unknown) => {
  void recordServerError({service: 'worker', route: 'unhandledRejection', error: reason});
});

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
