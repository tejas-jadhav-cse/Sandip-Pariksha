import {type Job, Worker} from 'bullmq';
import {loadDotEnv} from '../lib/load-dotenv';
import {getEnv} from '../lib/env';
import {createQueueConnection} from '../lib/redis';
import {logger} from '../lib/logger';
import type {PdfTextJob} from '../lib/content/queue';
import type {ExamDeadlineJob} from '../lib/attempts/queue';
import {ALL_QUEUES, QUEUE, type QueueName} from './queues';
import {processExamDeadline} from './processors/exam-deadline';
import {processPdfText} from './processors/pdf-text';

// Must run before getEnv(), which reads process.env lazily on first call.
loadDotEnv();
getEnv();

/**
 * BullMQ worker process (spec §4).
 *
 * A worker per queue. A queue with no processor yet still gets one, with a
 * handler that fails loudly: a job quietly sitting in a queue nobody consumes
 * is far harder to notice than a job that errors. Processors arrive with the
 * features that need them — PDF text in M4, auto-submit in M7, analytics
 * roll-ups in M10.
 */
const connection = createQueueConnection();

type Processor = (job: Job) => Promise<void>;

const PROCESSORS: Partial<Record<QueueName, Processor>> = {
  [QUEUE.PDF_TEXT]: (job) => processPdfText(job as Job<PdfTextJob>),
  [QUEUE.EXAM_DEADLINE]: (job) => processExamDeadline(job as Job<ExamDeadlineJob>),
};

const workers = ALL_QUEUES.map((name: QueueName) => {
  const processor: Processor =
    PROCESSORS[name] ??
    (async (job) => {
      logger.warn('worker.unhandled_job', {queue: name, jobId: job.id, jobName: job.name});
      throw new Error(`No processor registered for queue "${name}" yet`);
    });

  return new Worker(name, processor, {connection, concurrency: 4});
});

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
