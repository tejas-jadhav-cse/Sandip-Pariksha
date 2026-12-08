'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {UnreadableFileError} from '@/lib/importers/table';
import {storeSlipBatch} from '@/lib/students/slip-batch';
import {
  addStudent,
  commitImportJob,
  createImportJob,
  moveToBatch,
  resetPasswords,
  setBlocked,
  setClassAndStream,
  unlockAccounts,
} from '@/lib/students/service';

/**
 * Everything the students screen posts (spec §12.3).
 *
 * The layout's guard decides what renders; it does not protect data, so every
 * action here checks the capability again before it touches anything
 * (`lib/rbac.ts`, spec §6). The work itself lives in `lib/students/service.ts`.
 *
 * Each action returns a small state object rather than throwing, because every
 * one of them is reachable from a form a teacher is standing in front of: an
 * error has to be something they can read and act on.
 */

export interface ActionState {
  ok: boolean;
  message?: string;
  /** Set when passwords were issued: the token the slips download needs. */
  slipToken?: string;
  /** How many students the action touched. */
  count?: number;
  /** Set by the upload, so the screen can open step 2 for this job. */
  importJobId?: string;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const idList = z.array(z.string().min(1)).min(1, 'Select at least one student');

function fail(message: string): ActionState {
  return {ok: false, message};
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export async function uploadStudentFile(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await requireAction('students.manage');

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return fail('Choose a CSV or Excel file first');
  if (file.size > MAX_UPLOAD_BYTES) return fail('That file is larger than 5 MB');

  try {
    const job = await createImportJob(me.id, file.name, new Uint8Array(await file.arrayBuffer()));
    revalidatePath('/f/students');
    return {ok: true, importJobId: job.id};
  } catch (error) {
    if (error instanceof UnreadableFileError) return fail(error.message);
    throw error;
  }
}

export async function confirmImport(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await requireAction('students.manage');

  const jobId = String(formData.get('jobId') ?? '');
  if (!jobId) return fail('That import is no longer available');
  const updateExisting = formData.get('updateExisting') === 'on';

  const result = await commitImportJob(me.id, jobId, {updateExisting});

  // Nobody has seen these passwords yet, and after this they never can again.
  const slipToken =
    result.issued.length > 0
      ? await storeSlipBatch({
          issuedById: me.id,
          heading: 'Newly imported students',
          issuedAt: new Date().toISOString(),
          students: result.issued,
        })
      : undefined;

  revalidatePath('/f/students');
  return {ok: true, count: result.created, slipToken};
}

// ---------------------------------------------------------------------------
// Selection actions
// ---------------------------------------------------------------------------

export async function resetPasswordsAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await requireAction('students.issuePassword');

  const parsed = idList.safeParse(formData.getAll('userId').map(String));
  if (!parsed.success) return fail('Select at least one student');

  const issued = await resetPasswords(me.id, parsed.data);
  if (issued.length === 0) return fail('None of those students could be found');

  const slipToken = await storeSlipBatch({
    issuedById: me.id,
    heading: 'Reset passwords',
    issuedAt: new Date().toISOString(),
    students: issued,
  });

  revalidatePath('/f/students');
  return {ok: true, count: issued.length, slipToken};
}

export async function setBlockedAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await requireAction('students.manage');

  const parsed = idList.safeParse(formData.getAll('userId').map(String));
  if (!parsed.success) return fail('Select at least one student');
  const blocked = formData.get('blocked') === 'true';

  const count = await setBlocked(me.id, parsed.data, blocked);
  revalidatePath('/f/students');
  return {ok: true, count};
}

/**
 * Clears a lock from wrong passwords (spec §16: five attempts, fifteen
 * minutes). Separate from unblocking: this one leaves the password alone.
 */
export async function unlockAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await requireAction('students.manage');

  const parsed = idList.safeParse(formData.getAll('userId').map(String));
  if (!parsed.success) return fail('Select at least one student');

  const count = await unlockAccounts(me.id, parsed.data);
  revalidatePath('/f/students');
  return {ok: true, count};
}

export async function setClassAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  // Spec §1: only faculty and the super admin may ever do this.
  const me = await requireAction('students.setClass');

  const parsed = idList.safeParse(formData.getAll('userId').map(String));
  if (!parsed.success) return fail('Select at least one student');

  const streamCode = String(formData.get('streamCode') ?? '').trim();
  const division = String(formData.get('division') ?? '').trim();
  if (!streamCode && !division) return fail('Choose a stream, a division, or both');

  try {
    const count = await setClassAndStream(me.id, parsed.data, {
      streamCode: streamCode || undefined,
      division: division || undefined,
    });
    revalidatePath('/f/students');
    return {ok: true, count};
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That change could not be saved');
  }
}

export async function moveToBatchAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await requireAction('batches.manage');

  const parsed = idList.safeParse(formData.getAll('userId').map(String));
  if (!parsed.success) return fail('Select at least one student');

  const batchId = String(formData.get('batchId') ?? '');
  if (!batchId) return fail('Choose a batch');

  try {
    const count = await moveToBatch(me.id, parsed.data, batchId);
    revalidatePath('/f/students');
    return {ok: true, count};
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That batch could not be found');
  }
}

// ---------------------------------------------------------------------------
// One student
// ---------------------------------------------------------------------------

const newStudent = z.object({
  prn: z.string().trim().min(1, 'PRN is required'),
  fullName: z.string().trim().min(1, 'Full name is required'),
  streamCode: z.string().trim().min(1, 'Stream is required'),
  division: z.string().trim().min(1, 'Division is required'),
  rollNo: z.string().trim().optional(),
  academicYearLabel: z.string().trim().min(1, 'Academic year is required'),
  mobile: z.string().trim().optional(),
  email: z.string().trim().optional(),
  parentName: z.string().trim().optional(),
  parentMobile: z.string().trim().optional(),
});

export async function addStudentAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await requireAction('students.manage');

  const parsed = newStudent.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? 'Check the details and try again');
  }

  try {
    const issued = await addStudent(me.id, parsed.data);
    const slipToken = await storeSlipBatch({
      issuedById: me.id,
      heading: issued.fullName,
      issuedAt: new Date().toISOString(),
      students: [issued],
    });
    revalidatePath('/f/students');
    return {ok: true, count: 1, slipToken};
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That student could not be added');
  }
}
