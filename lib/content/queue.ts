import {Queue} from 'bullmq';
import {logger} from '../logger';
import {createQueueConnection} from '../redis';
import {QUEUE} from '../../worker/queues';

/**
 * Handing PDF text extraction to the worker (spec §13.4).
 *
 * Extraction is slow and the teacher who just uploaded a file is standing in
 * front of the screen, so it never happens in the request. The text is only
 * used by search (Phase 2) and the coverage view, so a job that is late — or
 * one that never runs, because nobody started the worker in development —
 * costs nothing that matters today.
 *
 * That is why a failure to enqueue is logged and swallowed: the upload
 * succeeded, and refusing it because Redis blinked would be the worse answer.
 */
const globalForQueue = globalThis as unknown as {pdfTextQueue?: Queue};

export const PDF_TEXT_JOB = 'extract-content-text';

function pdfTextQueue(): Queue {
  globalForQueue.pdfTextQueue ??= new Queue(QUEUE.PDF_TEXT, {
    connection: createQueueConnection(),
    defaultJobOptions: {
      attempts: 3,
      backoff: {type: 'exponential', delay: 5_000},
      removeOnComplete: {count: 200},
      removeOnFail: {count: 500},
    },
  });
  return globalForQueue.pdfTextQueue;
}

export interface PdfTextJob {
  contentItemId: string;
}

/**
 * One job per item: a file replaced twice in a minute only needs its newest
 * text, and the id is stable because each upload is its own row.
 *
 * A dash, not a colon. BullMQ builds its own Redis keys with colons and
 * rejects a custom id containing one — and because a failed enqueue is
 * deliberately swallowed below, getting this wrong means extraction silently
 * never happens. It did, once.
 */
export function pdfTextJobId(contentItemId: string): string {
  return `pdf-text-${contentItemId}`;
}

export async function enqueuePdfText(contentItemId: string): Promise<void> {
  try {
    await pdfTextQueue().add(PDF_TEXT_JOB, {contentItemId} satisfies PdfTextJob, {
      jobId: pdfTextJobId(contentItemId),
    });
  } catch (error) {
    logger.error('content.pdf_text.enqueue_failed', {
      contentItemId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
