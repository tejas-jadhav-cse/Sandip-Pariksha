'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {createBatch, deleteBatch, renameBatch} from '@/lib/batches/service';

/**
 * Batch CRUD (spec §12.3). Faculty and the super admin both hold
 * `batches.manage`; the check is here rather than in the page because a server
 * action is its own entry point.
 */

export interface BatchActionState {
  ok: boolean;
  message?: string;
}

const create = z.object({
  name: z.string().trim().min(1, 'Give the batch a name'),
  academicYearId: z.string().min(1, 'Choose an academic year'),
  streamId: z.string().min(1, 'Choose a stream'),
});

function fail(message: string): BatchActionState {
  return {ok: false, message};
}

export async function createBatchAction(
  _previous: BatchActionState,
  formData: FormData,
): Promise<BatchActionState> {
  const me = await requireAction('batches.manage');

  const parsed = create.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Check the details');

  try {
    await createBatch(me.id, parsed.data);
    revalidatePath('/f/batches');
    return {ok: true};
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That batch could not be created');
  }
}

export async function renameBatchAction(
  _previous: BatchActionState,
  formData: FormData,
): Promise<BatchActionState> {
  const me = await requireAction('batches.manage');

  const id = String(formData.get('id') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  if (!id || !name) return fail('Give the batch a name');

  try {
    await renameBatch(me.id, id, name);
    revalidatePath('/f/batches');
    return {ok: true};
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That batch could not be renamed');
  }
}

export async function deleteBatchAction(
  _previous: BatchActionState,
  formData: FormData,
): Promise<BatchActionState> {
  const me = await requireAction('batches.manage');

  const id = String(formData.get('id') ?? '');
  if (!id) return fail('That batch does not exist');

  await deleteBatch(me.id, id);
  revalidatePath('/f/batches');
  return {ok: true};
}
