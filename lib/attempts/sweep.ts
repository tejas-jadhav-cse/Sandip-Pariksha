import {AttemptStatus, LiveState, SubmitReason} from '@prisma/client';
import {logger} from '../logger';
import {prisma} from '../prisma';
import {finishAttempt} from './service';
import {EXPIRY_GRACE_MS} from './exam';

/**
 * The sweep: every attempt whose deadline has passed, submitted (spec §10.2).
 *
 * Three things end a paper and this is the one that needs nobody present. The
 * delayed job per attempt is the designed route; it can be lost — Redis
 * flushed, a job removed by hand, a deploy between the schedule and the
 * deadline — and a paper that nobody ever submits is a paper with no marks.
 * So once a minute the worker asks the database directly.
 *
 * It is deliberately a query against `Attempt`, not against the queue: the
 * database is the thing that knows, and it is the thing that will still know
 * after Redis has been restarted.
 */

/** Never close more than this in one pass; the next pass takes the rest. */
const SWEEP_LIMIT = 500;

/** How often the worker — and, from M9, the realtime server — sweeps. */
export const SWEEP_EVERY_MS = 60_000;

export interface SweepResult {
  found: number;
  submitted: number;
}

export async function sweepExpiredAttempts(now = new Date()): Promise<SweepResult> {
  const due = await prisma.attempt.findMany({
    where: {
      status: AttemptStatus.IN_PROGRESS,
      deadlineAt: {not: null, lt: new Date(now.getTime() - EXPIRY_GRACE_MS)},
      // A paused live exam's clock is stopped; resuming moves its deadlines
      // on by the pause (spec §15), so they are not due yet.
      OR: [{liveExamId: null}, {liveExam: {state: {not: LiveState.PAUSED}}}],
    },
    orderBy: {deadlineAt: 'asc'},
    take: SWEEP_LIMIT,
    select: {id: true, userId: true},
  });

  if (due.length === 0) return {found: 0, submitted: 0};

  let submitted = 0;
  for (const attempt of due) {
    try {
      // One at a time, and one failure does not stop the rest: a single
      // attempt with a broken paper must not hold up a hall full of others.
      const result = await finishAttempt({id: attempt.userId}, attempt.id, SubmitReason.TIMER);
      if (result) submitted += 1;
    } catch (error) {
      logger.error('exam.sweep.failed', {
        attemptId: attempt.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (submitted > 0) {
    logger.info('exam.sweep.submitted', {found: due.length, submitted});
  }

  return {found: due.length, submitted};
}
