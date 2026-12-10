'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {type SaveMarkOutcome, recheck as recheckMark, saveMark} from '@/lib/checking/service';
import {releaseLock} from '@/lib/checking/locks';

/**
 * Saving a mark (spec §12.3).
 *
 * Marks are the one thing on this screen that changes a student's result, so
 * every call starts from the capability check rather than from the page that
 * drew the button — a faculty id in a form field is a guess until the session
 * says otherwise.
 */

const mark = z.object({
  attemptId: z.string().min(1).max(64),
  questionId: z.string().min(1).max(64),
  // Half marks, 0 to 5: the ceiling per question is checked against the
  // question itself in the service.
  marks: z.number().min(0).max(5),
  remark: z.string().max(2000).optional(),
});

export async function saveMarkAction(input: unknown): Promise<SaveMarkOutcome> {
  const user = await requireAction('checking.manage');

  const parsed = mark.safeParse(input);
  if (!parsed.success) return {ok: false, reason: 'invalid'};

  const outcome = await saveMark(user, parsed.data);
  if (outcome.ok) {
    revalidatePath('/f/checking');
    revalidatePath('/f');
  }
  return outcome;
}

const recheckInput = mark.extend({reason: z.string().min(3).max(2000)});

export async function recheckAction(input: unknown): Promise<SaveMarkOutcome> {
  const user = await requireAction('checking.manage');

  const parsed = recheckInput.safeParse(input);
  if (!parsed.success) return {ok: false, reason: 'invalid'};

  const outcome = await recheckMark(user, parsed.data);
  if (outcome.ok) revalidatePath('/f/checking');
  return outcome;
}

/** Lets go of a row a checker moved away from without marking. */
export async function releaseAction(attemptId: string, questionId: string): Promise<void> {
  await requireAction('checking.manage');
  await releaseLock(attemptId, questionId);
}
