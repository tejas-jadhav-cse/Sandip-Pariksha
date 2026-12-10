'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {commitPaperImport} from '@/lib/live/paper-import';
import {type CreateOutcome, createLiveExam} from '@/lib/live/service';
import {releaseReservedQuestions} from '@/lib/live/reserved';

/**
 * Scheduling a live exam (spec §12.3).
 *
 * Every call starts from the capability check. A live exam decides what a
 * hall full of students sits and when, so the form that drew the button is
 * not evidence of anything.
 */

const create = z.object({
  title: z.string().min(1).max(200),
  paperId: z.string().min(1).max(64),
  batchIds: z.array(z.string().min(1).max(64)).min(1).max(20),
  scheduledAt: z.string().min(1),
  durationMin: z.number().int().min(5).max(600).optional(),
  rules: z
    .object({
      warningLimit: z.number().int().min(1).max(10),
      autoSubmitOnLimit: z.boolean(),
      shuffle: z.boolean(),
      releaseAnswers: z.boolean(),
      releaseQ7Q8: z.boolean(),
    })
    .partial()
    .optional(),
});

export type CreateLiveResult = CreateOutcome | {ok: false; reason: 'invalid'};

export async function createLiveExamAction(input: unknown): Promise<CreateLiveResult> {
  const user = await requireAction('liveExam.manage');

  const parsed = create.safeParse(input);
  if (!parsed.success) return {ok: false, reason: 'invalid'};

  const scheduledAt = new Date(parsed.data.scheduledAt);
  if (Number.isNaN(scheduledAt.getTime())) return {ok: false, reason: 'invalid'};

  const outcome = await createLiveExam(user, {...parsed.data, scheduledAt});
  if (outcome.ok) revalidatePath('/f/live');
  return outcome;
}

export type CommitPaperResult =
  {ok: true; paperId: string; questions: number; items: number} | {ok: false; message: string};

/**
 * Moves a finished exam's held-back questions into the practice bank (D-62).
 *
 * Deliberately one-way and deliberately not automatic: keeping them reserved
 * is the default because releasing cannot be undone — students start meeting
 * them in mocks the moment it happens.
 */
export async function releaseQuestionsAction(
  liveExamId: string,
): Promise<{ok: true; released: number}> {
  const user = await requireAction('liveExam.manage');
  const result = await releaseReservedQuestions(user, liveExamId);

  revalidatePath(`/f/live/${liveExamId}`);
  revalidatePath('/f/questions');
  return {ok: true, ...result};
}

/** Turns a previewed §13.3 workbook into a fixed paper a live exam can use. */
export async function commitPaperAction(importId: string): Promise<CommitPaperResult> {
  const user = await requireAction('liveExam.manage');

  try {
    const result = await commitPaperImport(user.id, importId);
    revalidatePath('/f/live/new');
    return {ok: true, ...result};
  } catch (error) {
    return {ok: false, message: error instanceof Error ? error.message : 'That upload failed'};
  }
}
