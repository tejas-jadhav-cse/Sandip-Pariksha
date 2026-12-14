import {AttemptStatus} from '@prisma/client';
import {prisma} from '../prisma';

/**
 * The latest word on every question a student has answered (v2 §4).
 *
 * Mistakes are "wrong the last time you answered it". The answers now come
 * from two places: practice sessions (summaries, with the ids they got right
 * and wrong) and submitted timed papers (their scored answers). Whichever is
 * newer wins, so a question got wrong in a mock and right in practice today
 * is no longer a mistake.
 */

export interface Verdict {
  correct: boolean;
  at: Date;
}

export async function latestVerdicts(userId: string): Promise<Map<string, Verdict>> {
  const [sessions, responses] = await Promise.all([
    prisma.practiceSession.findMany({
      where: {userId},
      select: {endedAt: true, wrongQuestionIds: true, correctQuestionIds: true},
    }),
    prisma.response.findMany({
      where: {
        attempt: {userId, status: AttemptStatus.SUBMITTED, isPreview: false},
        isCorrect: {not: null},
      },
      select: {questionId: true, isCorrect: true, attempt: {select: {submittedAt: true}}},
    }),
  ]);

  const latest = new Map<string, Verdict>();
  const offer = (questionId: string, correct: boolean, at: Date) => {
    const current = latest.get(questionId);
    if (!current || current.at < at) latest.set(questionId, {correct, at});
  };

  for (const session of sessions) {
    for (const id of session.wrongQuestionIds) offer(id, false, session.endedAt);
    for (const id of session.correctQuestionIds) offer(id, true, session.endedAt);
  }
  for (const response of responses) {
    offer(response.questionId, response.isCorrect!, response.attempt.submittedAt ?? new Date(0));
  }

  return latest;
}

/** Question ids whose latest answer was wrong, newest first. */
export async function mistakeIds(userId: string, limit?: number): Promise<string[]> {
  const verdicts = await latestVerdicts(userId);
  const wrong = [...verdicts.entries()]
    .filter(([, verdict]) => !verdict.correct)
    .sort((a, b) => b[1].at.getTime() - a[1].at.getTime())
    .map(([id]) => id);
  return limit === undefined ? wrong : wrong.slice(0, limit);
}
