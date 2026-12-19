import {getRedis} from '../redis';

/**
 * One answer, one checker at a time (spec §12.3).
 *
 * Two teachers splitting a paper between them is the normal case, and the
 * thing to avoid is both landing on answer 13 and one of them silently
 * overwriting the other's mark. So opening an answer takes a lock on it, and
 * the queue skips anything locked by somebody else.
 *
 * Redis with a TTL rather than a database column, for the reason locks
 * usually want one: a teacher who closes the laptop mid-answer must not leave
 * a row locked forever, and there is nobody to clean it up. Five minutes of
 * idle and it expires on its own; every save and every fetch renews it.
 *
 * A lock is a courtesy, not a guarantee. If Redis is down nothing locks and
 * two teachers can collide — and that is the right failure, because the
 * alternative is a checking screen nobody can use at all.
 */

export const LOCK_TTL_S = 300;

function key(attemptId: string, questionId: string): string {
  return `checking:lock:${attemptId}:${questionId}`;
}

export interface LockHolder {
  facultyId: string;
  name: string;
}

/**
 * Takes the lock, or says who holds it.
 *
 * Re-taking a lock you already hold renews it — which is what a checker
 * pressing Save and then being handed the same row again does.
 */
export async function takeLock(
  attemptId: string,
  questionId: string,
  holder: LockHolder,
): Promise<{ok: true} | {ok: false; heldBy: LockHolder}> {
  const value = JSON.stringify(holder);

  try {
    const redis = getRedis();
    const taken = await redis.set(key(attemptId, questionId), value, 'EX', LOCK_TTL_S, 'NX');
    if (taken === 'OK') return {ok: true};

    const current = await redis.get(key(attemptId, questionId));
    const held = current ? (JSON.parse(current) as LockHolder) : null;

    if (held && held.facultyId === holder.facultyId) {
      await redis.set(key(attemptId, questionId), value, 'EX', LOCK_TTL_S);
      return {ok: true};
    }

    return {ok: false, heldBy: held ?? {facultyId: 'unknown', name: 'another teacher'}};
  } catch {
    // Redis down: nobody is locked out of their own work.
    return {ok: true};
  }
}

/** Who holds each of these, if anyone. Used to skip locked rows in the queue. */
export async function heldLocks(
  attemptIds: readonly {attemptId: string; questionId: string}[],
): Promise<Map<string, LockHolder>> {
  if (attemptIds.length === 0) return new Map();

  try {
    const values = await getRedis().mget(
      ...attemptIds.map((entry) => key(entry.attemptId, entry.questionId)),
    );

    const held = new Map<string, LockHolder>();
    values.forEach((value, index) => {
      if (!value) return;
      const entry = attemptIds[index]!;
      try {
        held.set(`${entry.attemptId}:${entry.questionId}`, JSON.parse(value) as LockHolder);
      } catch {
        // A corrupt value is not a lock.
      }
    });
    return held;
  } catch {
    return new Map();
  }
}

/**
 * Lets go of a lock. With a holder, only if that holder has it: a teacher
 * moving on (Skip, Previous) must never free an answer somebody else opened.
 */
export async function releaseLock(
  attemptId: string,
  questionId: string,
  holder?: LockHolder,
): Promise<void> {
  try {
    const redis = getRedis();
    if (holder) {
      const current = await redis.get(key(attemptId, questionId));
      const held = current ? (JSON.parse(current) as LockHolder) : null;
      if (held && held.facultyId !== holder.facultyId) return;
    }
    await redis.del(key(attemptId, questionId));
  } catch {
    // It will expire by itself.
  }
}
