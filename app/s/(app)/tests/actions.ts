'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireUser} from '@/lib/auth/current-user';
import {SECTION_CODES} from '@/lib/engine/blueprint';
import {isMix} from '@/lib/engine/difficulty';
import {type StartResult, startAttempt} from '@/lib/attempts/service';

/**
 * Starting a timed paper from Tests or the custom-mock builder (v2 §3).
 *
 * Start opens the paper on its instructions page; the clock starts only when
 * the student presses Start there (`/api/attempts/:id/begin`). A paper
 * already open is resumed rather than drawn twice, and a different custom
 * mock under way comes back as `open` so the builder can ask — `replaceOpen`
 * is the student's answer (UI review, 19 Dec 2026).
 *
 * The user comes from `requireUser` and every lookup in the service is scoped
 * to that student's own stream: an id from the browser is only a guess.
 */

const sectionCode = z.enum(SECTION_CODES);

const startRequest = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('CUSTOM'),
    chapterCodes: z.array(z.string().min(1)).min(1).max(20),
    sections: z.array(sectionCode).optional(),
    mix: z
      .object({EASY: z.number(), MEDIUM: z.number(), HARD: z.number()})
      .refine(isMix)
      .nullish(),
    replaceOpen: z.boolean().optional(),
  }),
  z.object({kind: z.literal('FULL_MOCK')}),
  z.object({kind: z.literal('PAPER'), paperId: z.string().min(1).max(64)}),
]);

export type StartTimedResult = StartResult | {ok: false; reason: 'invalid'};

export async function startTimedPaperAction(request: unknown): Promise<StartTimedResult> {
  const user = await requireUser();
  const parsed = startRequest.safeParse(request);
  if (!parsed.success) return {ok: false, reason: 'invalid'};

  const result = await startAttempt(user, parsed.data);
  if (result.ok) revalidatePath('/s/tests');
  return result;
}
