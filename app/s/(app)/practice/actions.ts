'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireUser} from '@/lib/auth/current-user';
import {SECTION_CODES} from '@/lib/engine/blueprint';
import {toggleBookmark} from '@/lib/attempts/bookmarks';
import {type StartResult, startAttempt} from '@/lib/attempts/service';

/**
 * The student actions that are not answers (spec §12.2, v2 §3–§4).
 *
 * Starting a timed paper — the full mock, a custom mock, a teacher's model,
 * previous-year or series paper — and bookmarking. Practice answers are
 * checked in the browser and arrive once per session as a summary
 * (`/api/practice/sessions`), so there is no per-answer action any more.
 *
 * Each action starts from `requireUser` and hands the user to the service,
 * which scopes every lookup to that student's own stream and active syllabus.
 * An id arriving from the browser is a guess until the service has found it
 * inside that scope.
 */

const sectionCode = z.enum(SECTION_CODES);

const startRequest = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('CUSTOM'),
    chapterCodes: z.array(z.string().min(1)).min(1).max(20),
    sections: z.array(sectionCode).optional(),
  }),
  z.object({kind: z.literal('FULL_MOCK')}),
  z.object({kind: z.literal('PAPER'), paperId: z.string().min(1).max(64)}),
]);

export type StartActionResult = StartResult | {ok: false; reason: 'invalid'};

export async function startPracticeAction(request: unknown): Promise<StartActionResult> {
  const user = await requireUser();
  const parsed = startRequest.safeParse(request);
  if (!parsed.success) return {ok: false, reason: 'invalid'};

  const result = await startAttempt(user, parsed.data);
  if (result.ok) revalidatePath('/s/tests');
  return result;
}

/** One small request per bookmark, during practice or anywhere else. */
export async function toggleBookmarkAction(questionId: string): Promise<boolean> {
  const user = await requireUser();
  const saved = await toggleBookmark(user, questionId);
  revalidatePath('/s/bookmarks');
  return saved;
}
