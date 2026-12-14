'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireUser} from '@/lib/auth/current-user';
import {SECTION_CODES} from '@/lib/engine/blueprint';
import {toggleBookmark} from '@/lib/attempts/bookmarks';
import {
  type AnswerOutcome,
  type AttemptResult,
  type PracticeView,
  type StartResult,
  answerPractice,
  finishAttempt,
  practiceView,
  startAttempt,
} from '@/lib/attempts/service';

/**
 * Everything the practice screens post (spec §12.2).
 *
 * Each action starts from `requireUser` and hands the user to the service,
 * which scopes every lookup to that student's own stream and active syllabus.
 * A concept id, a chapter code or an attempt id arriving from the browser is
 * treated as a guess until the service has found it inside that scope — the
 * page that rendered the button is not evidence.
 *
 * Answers arrive in display space ("the second option"). The service maps them
 * through the attempt's seed before storing, so nothing here has to know what
 * order the screen was in.
 */

const sectionCode = z.enum(SECTION_CODES);

const startRequest = z.discriminatedUnion('kind', [
  z.object({kind: z.literal('QUICK'), conceptId: z.string().min(1)}),
  z.object({kind: z.literal('CONCEPT'), conceptIds: z.array(z.string().min(1)).min(1).max(20)}),
  z.object({kind: z.literal('CHAPTER'), chapterCode: z.string().min(1)}),
  z.object({kind: z.literal('PRACTICE')}),
  z.object({kind: z.literal('BOOKMARKS')}),
  z.object({
    kind: z.literal('CUSTOM'),
    chapterCodes: z.array(z.string().min(1)).min(1).max(20),
    sections: z.array(sectionCode).optional(),
  }),
  z.object({kind: z.literal('FULL_MOCK')}),
  z.object({kind: z.literal('PAPER'), paperId: z.string().min(1).max(64)}),
]);

const answerInput = z.object({
  questionId: z.string().min(1),
  answer: z.discriminatedUnion('kind', [
    z.object({kind: z.literal('text'), value: z.string().max(4000)}),
    z.object({kind: z.literal('bool'), value: z.boolean()}),
    z.object({kind: z.literal('choice'), indexes: z.array(z.number().int().min(0).max(25))}),
    z.object({kind: z.literal('match'), rightIndex: z.number().int().min(0).max(25)}),
    z.object({kind: z.literal('none')}),
  ]),
});

export type StartActionResult = StartResult | {ok: false; reason: 'invalid'};

export async function startPracticeAction(request: unknown): Promise<StartActionResult> {
  const user = await requireUser();
  const parsed = startRequest.safeParse(request);
  if (!parsed.success) return {ok: false, reason: 'invalid'};

  const result = await startAttempt(user, parsed.data);
  if (result.ok) {
    revalidatePath('/s/practice');
    revalidatePath('/s/tests');
  }
  return result;
}

export async function practiceViewAction(attemptId: string): Promise<PracticeView | null> {
  const user = await requireUser();
  return practiceView(user, attemptId);
}

export async function answerAction(attemptId: string, inputs: unknown): Promise<AnswerOutcome> {
  const user = await requireUser();
  const parsed = z.array(answerInput).min(1).max(10).safeParse(inputs);
  if (!parsed.success) return {ok: false, reason: 'unknown-question'};

  return answerPractice(user, attemptId, parsed.data);
}

export async function finishAction(attemptId: string): Promise<AttemptResult | null> {
  const user = await requireUser();
  const result = await finishAttempt(user, attemptId);
  if (result) {
    // The syllabus dots and the weak-concept list read the roll-ups this just
    // wrote, so the pages that show them have to be re-rendered.
    revalidatePath('/s');
    revalidatePath('/s/syllabus');
    revalidatePath('/s/practice');
    revalidatePath('/s/bookmarks');
  }
  return result;
}

export async function toggleBookmarkAction(questionId: string): Promise<boolean> {
  const user = await requireUser();
  const saved = await toggleBookmark(user, questionId);
  revalidatePath('/s/bookmarks');
  return saved;
}
