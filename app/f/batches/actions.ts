'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {
  BatchError,
  batchCandidates,
  batchMembers,
  createBatch,
  deleteBatch,
  removeFromBatch,
  renameBatch,
} from '@/lib/batches/service';
import {StudentError, moveToBatch} from '@/lib/students/service';

/**
 * Batch CRUD and membership (spec §12.3). Faculty and the super admin both
 * hold `batches.manage`; the check is here rather than in the page because a
 * server action is its own entry point.
 *
 * A refusal is a message key under `batches.error`, never English text, so
 * the Marathi screen says it in Marathi.
 */

export type BatchActionError =
  | 'nameRequired'
  | 'yearRequired'
  | 'streamRequired'
  | 'nameTaken'
  | 'batchMissing'
  | 'selectStudents'
  | 'failed';

export interface BatchActionState {
  ok: boolean;
  error?: BatchActionError;
  values?: Record<string, string | number>;
  /** How many students a membership change touched. */
  count?: number;
}

export interface BatchMemberView {
  userId: string;
  prn: string;
  fullName: string;
  division: string;
}

const create = z.object({
  name: z.string().trim().min(1),
  academicYearId: z.string().min(1),
  streamId: z.string().min(1),
});

const MISSING: Record<string, BatchActionError> = {
  name: 'nameRequired',
  academicYearId: 'yearRequired',
  streamId: 'streamRequired',
};

function fail(error: BatchActionError, values?: Record<string, string | number>): BatchActionState {
  return {ok: false, error, values};
}

function refused(error: unknown): BatchActionState {
  if (error instanceof BatchError || error instanceof StudentError) {
    return fail(error.code === 'nameTaken' ? 'nameTaken' : 'batchMissing', error.values);
  }
  throw error;
}

function refreshed(): void {
  revalidatePath('/f/batches');
  revalidatePath('/f/students');
}

export async function createBatchAction(
  _previous: BatchActionState,
  formData: FormData,
): Promise<BatchActionState> {
  const me = await requireAction('batches.manage');

  const parsed = create.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return fail(MISSING[String(parsed.error.issues[0]?.path[0] ?? '')] ?? 'failed');
  }

  try {
    await createBatch(me.id, parsed.data);
    refreshed();
    return {ok: true};
  } catch (error) {
    return refused(error);
  }
}

export async function renameBatchAction(
  _previous: BatchActionState,
  formData: FormData,
): Promise<BatchActionState> {
  const me = await requireAction('batches.manage');

  const id = String(formData.get('id') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  if (!id) return fail('batchMissing');
  if (!name) return fail('nameRequired');

  try {
    await renameBatch(me.id, id, name);
    refreshed();
    return {ok: true};
  } catch (error) {
    return refused(error);
  }
}

export async function deleteBatchAction(
  _previous: BatchActionState,
  formData: FormData,
): Promise<BatchActionState> {
  const me = await requireAction('batches.manage');

  const id = String(formData.get('id') ?? '');
  if (!id) return fail('batchMissing');

  await deleteBatch(me.id, id);
  refreshed();
  return {ok: true};
}

// ---------------------------------------------------------------------------
// Members (spec §12.3: add and remove students)
// ---------------------------------------------------------------------------

/** Who is in the batch, and who of its course and year could join it. */
export async function batchMembersAction(
  batchId: string,
): Promise<{ok: boolean; members: BatchMemberView[]; candidates: BatchMemberView[]}> {
  await requireAction('batches.manage');
  const [members, candidates] = await Promise.all([
    batchMembers(batchId),
    batchCandidates(batchId),
  ]);
  return {ok: true, members, candidates};
}

/** Adds students to the batch; each join is audited (`moveToBatch`). */
export async function addBatchMembersAction(
  batchId: string,
  userIds: string[],
): Promise<BatchActionState> {
  const me = await requireAction('batches.manage');
  if (userIds.length === 0) return fail('selectStudents');

  try {
    const count = await moveToBatch(me.id, userIds, batchId);
    refreshed();
    return {ok: true, count};
  } catch (error) {
    return refused(error);
  }
}

/** Takes students out of the batch; each leave is audited (`removeFromBatch`). */
export async function removeBatchMembersAction(
  batchId: string,
  userIds: string[],
): Promise<BatchActionState> {
  const me = await requireAction('batches.manage');
  if (userIds.length === 0) return fail('selectStudents');

  const count = await removeFromBatch(me.id, batchId, userIds);
  refreshed();
  return {ok: true, count};
}
