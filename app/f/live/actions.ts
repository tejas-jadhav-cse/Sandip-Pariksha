'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {forgetFacultyNavCounts} from '@/lib/faculty/nav-counts';
import {PaperImportError, type PaperImportFailure, commitPaperImport} from '@/lib/live/paper-import';
import {releaseReservedQuestions} from '@/lib/live/reserved';
import {
  type ChangeOutcome,
  type CreateOutcome,
  DURATION_MAX,
  DURATION_MIN,
  WARNING_LIMIT_MAX,
  WARNING_LIMIT_MIN,
  createLiveExam,
  deleteLiveExam,
  updateLiveExam,
} from '@/lib/live/service';

/**
 * Scheduling and changing a live exam (spec §12.3).
 *
 * Every call starts from the capability check. A live exam decides what a
 * hall full of students sits and when, so the form that drew the button is
 * not evidence of anything.
 *
 * Failures come back as codes, never English: the screen translates them
 * (`live.createFailed.*`, `live.changeFailed.*`).
 */

const examInput = z.object({
  title: z.string().min(1).max(200),
  paperId: z.string().min(1).max(64),
  batchIds: z.array(z.string().min(1).max(64)).min(1).max(20),
  scheduledAt: z.string().min(1),
  durationMin: z.number().int().min(DURATION_MIN).max(DURATION_MAX).optional(),
  rules: z
    .object({
      warningLimit: z.number().int().min(WARNING_LIMIT_MIN).max(WARNING_LIMIT_MAX),
      autoSubmitOnLimit: z.boolean(),
      shuffle: z.boolean(),
      releaseAnswers: z.boolean(),
      releaseQ7Q8: z.boolean(),
    })
    .partial()
    .optional(),
});

function parseExam(input: unknown) {
  const parsed = examInput.safeParse(input);
  if (!parsed.success) return null;
  const scheduledAt = new Date(parsed.data.scheduledAt);
  if (Number.isNaN(scheduledAt.getTime())) return null;
  return {...parsed.data, scheduledAt};
}

/** The list, the sidebar's live/lobby badge and the dashboard all show exams. */
function examsChanged(id?: string): void {
  forgetFacultyNavCounts();
  revalidatePath('/f/live');
  if (id) revalidatePath(`/f/live/${id}`);
  revalidatePath('/f');
}

export type CreateLiveResult = CreateOutcome | {ok: false; reason: 'invalid'};

export async function createLiveExamAction(input: unknown): Promise<CreateLiveResult> {
  const user = await requireAction('liveExam.manage');

  const data = parseExam(input);
  if (!data) return {ok: false, reason: 'invalid'};

  const outcome = await createLiveExam(user, data);
  if (outcome.ok) examsChanged();
  return outcome;
}

export type ChangeLiveResult = ChangeOutcome | {ok: false; reason: 'invalid'};

/** Edits or reschedules an exam that has not started (empty lobby included). */
export async function updateLiveExamAction(
  id: unknown,
  input: unknown,
): Promise<ChangeLiveResult> {
  const user = await requireAction('liveExam.manage');

  const examId = z.string().min(1).max(64).safeParse(id);
  const data = parseExam(input);
  if (!examId.success || !data) return {ok: false, reason: 'invalid'};

  const outcome = await updateLiveExam(user, examId.data, data);
  if (outcome.ok) examsChanged(examId.data);
  return outcome;
}

/** Deletes an exam that never ran. The paper stays. */
export async function deleteLiveExamAction(id: unknown): Promise<ChangeLiveResult> {
  const user = await requireAction('liveExam.manage');

  const examId = z.string().min(1).max(64).safeParse(id);
  if (!examId.success) return {ok: false, reason: 'invalid'};

  const outcome = await deleteLiveExam(user, examId.data);
  if (outcome.ok) examsChanged();
  return outcome;
}

export type CommitPaperResult =
  | {ok: true; paperId: string; questions: number; items: number}
  | {ok: false; reason: PaperImportFailure | 'failed'};

/**
 * Moves a finished exam's held-back questions into the practice bank (D-62).
 *
 * Deliberately one-way and deliberately not automatic: keeping them reserved
 * is the default because releasing cannot be undone — students start meeting
 * them in mocks the moment it happens. Refused until the exam has ended.
 */
export async function releaseQuestionsAction(
  liveExamId: unknown,
): Promise<{ok: true; released: number} | {ok: false; reason: 'not-found' | 'not-ended' | 'invalid'}> {
  const user = await requireAction('liveExam.manage');
  const examId = z.string().min(1).max(64).safeParse(liveExamId);
  if (!examId.success) return {ok: false, reason: 'invalid'};

  const result = await releaseReservedQuestions(user, examId.data);
  if (result.ok) {
    revalidatePath(`/f/live/${examId.data}`);
    revalidatePath('/f/questions');
  }
  return result;
}

/** Turns a previewed §13.3 workbook into a fixed paper a live exam can use. */
export async function commitPaperAction(importId: unknown): Promise<CommitPaperResult> {
  const user = await requireAction('liveExam.manage');
  const id = z.string().min(1).max(64).safeParse(importId);
  if (!id.success) return {ok: false, reason: 'gone'};

  try {
    const result = await commitPaperImport(user.id, id.data);
    revalidatePath('/f/live/new');
    return {ok: true, ...result};
  } catch (error) {
    if (error instanceof PaperImportError) return {ok: false, reason: error.code};
    return {ok: false, reason: 'failed'};
  }
}

/**
 * A live exam changed state in the control room (start, pause, resume, end).
 *
 * The change itself happens in the realtime process, which cannot reach this
 * process's cached sidebar counts; the control room calls this once the
 * server has acknowledged, so the "1 live" badge follows at once.
 */
export async function liveStateChangedAction(liveExamId: unknown): Promise<void> {
  await requireAction('liveExam.run');
  const examId = z.string().min(1).max(64).safeParse(liveExamId);
  examsChanged(examId.success ? examId.data : undefined);
}
