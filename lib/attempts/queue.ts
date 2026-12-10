import {Queue} from 'bullmq';
import {logger} from '../logger';
import {createQueueConnection} from '../redis';
import {QUEUE} from '../../worker/queues';

/**
 * Server-side auto-submit at an attempt's deadline (spec §10.2).
 *
 * The browser's countdown is a courtesy. This is the thing that actually ends
 * a paper: a delayed job, scheduled when the attempt is created, that submits
 * and scores whether or not a browser is still open. A student who closes the
 * laptop, loses power or kills the tab at 2 h 29 gets the same paper as one
 * who sat there — which is also what stops "my browser crashed" being a way
 * to leave a paper open indefinitely.
 *
 * A failure to enqueue is logged and swallowed, deliberately. The attempt has
 * already been created and refusing it because Redis blinked would be the
 * worse answer; the submit route and the student's own clock still work, and
 * the job id is stable so rescheduling repairs it.
 */
const globalForQueue = globalThis as unknown as {examDeadlineQueue?: Queue};

export const EXAM_DEADLINE_JOB = 'auto-submit';

function deadlineQueue(): Queue {
  globalForQueue.examDeadlineQueue ??= new Queue(QUEUE.EXAM_DEADLINE, {
    connection: createQueueConnection(),
    defaultJobOptions: {
      attempts: 3,
      backoff: {type: 'exponential', delay: 10_000},
      removeOnComplete: {count: 500},
      removeOnFail: {count: 1000},
    },
  });
  return globalForQueue.examDeadlineQueue;
}

export interface ExamDeadlineJob {
  attemptId: string;
  userId: string;
}

/** A dash, not a colon: BullMQ builds its own keys with colons (see D-21). */
export function examDeadlineJobId(attemptId: string): string {
  return `exam-deadline-${attemptId}`;
}

/**
 * Schedules — or reschedules — the auto-submit for one attempt.
 *
 * Extending a student's time (spec §15) removes the old job and adds a new
 * one, which is why the id is derived from the attempt rather than random.
 */
export async function scheduleAutoSubmit(
  attemptId: string,
  userId: string,
  deadlineAt: Date,
): Promise<void> {
  const delay = Math.max(0, deadlineAt.getTime() - Date.now());

  try {
    const queue = deadlineQueue();
    const jobId = examDeadlineJobId(attemptId);
    await queue.remove(jobId).catch(() => undefined);
    await queue.add(EXAM_DEADLINE_JOB, {attemptId, userId} satisfies ExamDeadlineJob, {
      jobId,
      delay,
    });
  } catch (error) {
    logger.error('exam.deadline.enqueue_failed', {
      attemptId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Drops the job for a paper the student submitted themselves. */
export async function cancelAutoSubmit(attemptId: string): Promise<void> {
  try {
    await deadlineQueue().remove(examDeadlineJobId(attemptId));
  } catch {
    // The job may have run, or never existed. Submitting twice is a no-op
    // anyway — `finishAttempt` refuses an attempt that is not in progress.
  }
}
