import {Queue} from 'bullmq';
import {QUEUE} from '../../worker/queues';
import {createQueueConnection} from '../redis';

/**
 * Handing a roadmap render to the worker (M10A §3).
 *
 * Opening a browser on a poster several thousand pixels tall, reading its
 * structure and making two PDFs takes seconds, not milliseconds, so it never
 * happens in the request (spec §0.8).
 *
 * Unlike PDF text extraction, **a failure to enqueue here is not swallowed**.
 * Extraction is a nicety: an upload whose text never gets indexed is still a
 * usable file. A roadmap that is never rendered is a row stuck on PROCESSING
 * for ever, with no list, no thumbnail and nothing a teacher can do about it
 * except wonder. So this throws, and the caller marks the upload failed with
 * a reason on the screen.
 */

const globalForQueue = globalThis as unknown as {roadmapQueue?: Queue};

export const ROADMAP_INGEST_JOB = 'ingest-roadmap';

export interface RoadmapIngestJob {
  assetId: string;
  revision: number;
}

function roadmapQueue(): Queue {
  globalForQueue.roadmapQueue ??= new Queue(QUEUE.ROADMAP_INGEST, {
    connection: createQueueConnection(),
    defaultJobOptions: {
      // A render that fails twice will fail a third time: the poster is what
      // it is. One retry covers a browser that could not start.
      attempts: 2,
      backoff: {type: 'fixed', delay: 10_000},
      removeOnComplete: {count: 100},
      removeOnFail: {count: 200},
    },
  });
  return globalForQueue.roadmapQueue;
}

/**
 * One job per revision, not per asset.
 *
 * A teacher who uploads, sees it is the wrong file and uploads again within
 * the minute must get a second render — and BullMQ treats a repeated job id
 * as the same job and drops the newer one. Keyed on the asset alone, the
 * second upload would sit on PROCESSING for ever.
 *
 * A dash, not a colon: BullMQ builds its own Redis keys with colons and
 * refuses a custom id containing one.
 */
export function roadmapIngestJobId(assetId: string, revision: number): string {
  return `roadmap-${assetId}-${revision}`;
}

/** The part of a BullMQ queue this needs, so a test can stand in for it. */
export type IngestQueue = Pick<Queue, 'add' | 'getJob'>;

/**
 * A failed render does not move the revision on, so uploading again after one
 * asks for the same job id — and BullMQ keeps finished jobs, so it would drop
 * the new one and leave the row on PROCESSING for ever (D-170). A finished
 * job with this id is cleared first; one still waiting or running is left be.
 */
export async function enqueueRoadmapIngest(
  assetId: string,
  revision: number,
  queue: IngestQueue = roadmapQueue(),
): Promise<void> {
  const jobId = roadmapIngestJobId(assetId, revision);

  const previous = await queue.getJob(jobId);
  if (previous) {
    const state = await previous.getState();
    if (state === 'failed' || state === 'completed') await previous.remove();
  }

  await queue.add(ROADMAP_INGEST_JOB, {assetId, revision} satisfies RoadmapIngestJob, {jobId});
}
