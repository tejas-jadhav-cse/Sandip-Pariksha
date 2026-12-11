import {Queue} from 'bullmq';
import {logger} from '../logger';
import {createQueueConnection} from '../redis';
import {QUEUE} from '../../worker/queues';

/**
 * Handing a poster's ingest to the worker (M10A §4).
 *
 * Rendering a poster, reading its structure and cutting eleven hundred tiles
 * takes about fifteen seconds. A teacher dropping seven of them is not going
 * to hold a request open for two minutes, so the upload returns as soon as
 * the file is stored and the work happens behind it.
 *
 * Unlike the PDF-text job, a failure to enqueue is NOT swallowed. There is
 * nothing useful on the other side of this one: a document left PROCESSING
 * with no job behind it is a row that never becomes a roadmap, and the
 * teacher needs to be told now rather than wonder tomorrow.
 */
const globalForQueue = globalThis as unknown as {roadmapQueue?: Queue};

export const ROADMAP_INGEST_JOB = 'ingest-roadmap';

function roadmapQueue(): Queue {
  globalForQueue.roadmapQueue ??= new Queue(QUEUE.ROADMAP_INGEST, {
    connection: createQueueConnection(),
    defaultJobOptions: {
      // Two, not three: a poster that fails twice fails for a reason a
      // retry will not fix, and each attempt costs a browser launch.
      attempts: 2,
      backoff: {type: 'exponential', delay: 10_000},
      removeOnComplete: {count: 50},
      removeOnFail: {count: 200},
    },
  });
  return globalForQueue.roadmapQueue;
}

export interface RoadmapIngestJob {
  documentId: string;
}

/**
 * A dash, not a colon: BullMQ builds its own Redis keys with colons and
 * rejects a custom id containing one (the lesson from M4's PDF text job).
 *
 * One job per document at a time, which is what §4 step 10 asks for — a
 * teacher who double-clicks Upload gets one ingest, not two browsers
 * fighting over the same rows.
 */
export function roadmapIngestJobId(documentId: string): string {
  return `roadmap-ingest-${documentId}`;
}

export async function enqueueRoadmapIngest(documentId: string): Promise<void> {
  try {
    await roadmapQueue().add(ROADMAP_INGEST_JOB, {documentId} satisfies RoadmapIngestJob, {
      jobId: roadmapIngestJobId(documentId),
    });
  } catch (error) {
    logger.error('roadmap.enqueue_failed', {
      documentId,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}
