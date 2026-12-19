import {type LockHolder, heldLocks, takeLock} from './locks';
import {answerKey, pickOrder} from './pending';

/**
 * Chooses the answer to show next and takes its lock (spec §12.3, D-59).
 *
 * Shared by the by-paper and by-question views so the two walk answers the
 * same way: forward from `after` (Save-and-next, Skip), backward from
 * `before` (Previous), skipping anything another teacher has open.
 */
export async function pickAnswer<T extends {attemptId: string; checkedAt: Date | null}>(
  responses: readonly T[],
  questionId: string,
  wanted: ReadonlySet<string>,
  me: LockHolder,
  options: {after?: string; before?: string; reviewing?: boolean},
): Promise<{chosen: T | null; lockedBy: LockHolder | null; hasPrevious: boolean}> {
  const indexOf = (attemptId: string | undefined) =>
    attemptId === undefined
      ? undefined
      : responses.findIndex((response) => response.attemptId === attemptId);

  const candidates = responses.map((response) => ({
    checked: response.checkedAt !== null,
    wanted: wanted.has(answerKey(response.attemptId, questionId)),
  }));

  const before = indexOf(options.before);
  const order = pickOrder(candidates, {
    after: indexOf(options.after),
    before: before !== undefined && before >= 0 ? before : undefined,
    reviewing: options.reviewing,
  });

  const locks = await heldLocks(
    order.map((index) => ({attemptId: responses[index]!.attemptId, questionId})),
  );

  let chosen: T | null = null;
  let chosenIndex = -1;
  let lockedBy: LockHolder | null = null;

  for (const index of order) {
    const response = responses[index]!;
    const held = locks.get(answerKey(response.attemptId, questionId));
    if (held && held.facultyId !== me.facultyId) {
      lockedBy ??= held;
      continue;
    }

    const taken = await takeLock(response.attemptId, questionId, me);
    if (!taken.ok) {
      lockedBy ??= taken.heldBy;
      continue;
    }

    chosen = response;
    chosenIndex = index;
    break;
  }

  return {
    chosen,
    lockedBy,
    // Previous is offered only when there is something behind this one.
    hasPrevious:
      chosenIndex > 0 &&
      pickOrder(candidates, {before: chosenIndex, reviewing: options.reviewing}).length > 0,
  };
}
