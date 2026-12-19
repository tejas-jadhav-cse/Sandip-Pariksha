import type {Job} from 'bullmq';
import {SubmitReason} from '@prisma/client';
import type {ExamDeadlineJob} from '../../lib/attempts/queue';
import {finishAttempt} from '../../lib/attempts/service';
import {logger} from '../../lib/logger';
import {prisma} from '../../lib/prisma';

/**
 * Ends a paper at its deadline (spec §10.2).
 *
 * The job fires even if the browser is long gone. It re-reads the attempt
 * rather than trusting the payload, because by the time it runs the student
 * may have submitted themselves, a teacher may have ended the exam, or the
 * deadline may have been extended — and only the row knows.
 */
export async function processExamDeadline(job: Job<ExamDeadlineJob>): Promise<void> {
  const {attemptId, userId} = job.data;

  const attempt = await prisma.attempt.findUnique({
    where: {id: attemptId},
    select: {
      id: true,
      userId: true,
      status: true,
      deadlineAt: true,
      liveExam: {select: {state: true}},
    },
  });

  if (!attempt || attempt.userId !== userId) {
    logger.warn('exam.deadline.gone', {attemptId});
    return;
  }

  if (attempt.status !== 'IN_PROGRESS') return;

  // Extended while this job was waiting: the reschedule added a new job, and
  // this one has nothing left to do.
  if (attempt.deadlineAt && attempt.deadlineAt.getTime() > Date.now() + 1_000) {
    logger.info('exam.deadline.extended', {attemptId, deadlineAt: attempt.deadlineAt});
    return;
  }

  // Paused by the teacher: the students' clocks are stopped, and resuming
  // moves every deadline on by the pause and schedules a new job (spec §15).
  if (attempt.liveExam?.state === 'PAUSED') {
    logger.info('exam.deadline.paused', {attemptId});
    return;
  }

  const result = await finishAttempt({id: userId}, attemptId, SubmitReason.TIMER);

  logger.info('exam.deadline.submitted', {
    attemptId,
    scoreAuto: result?.scoreAuto ?? null,
    manualPending: result?.manualPending ?? null,
  });
}
