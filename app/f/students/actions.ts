'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {removeFromBatch} from '@/lib/batches/service';
import {UnreadableFileError} from '@/lib/importers/table';
import {storeSlipBatch} from '@/lib/students/slip-batch';
import {
  StudentError,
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
 * error has to be something they can read and act on — in their language, so
 * a refusal is a message key under `students.error`, never English text.
 */

export type StudentActionError =
  | 'chooseFile'
  | 'fileTooLarge'
  | 'unreadableFile'
  | 'importGone'
  | 'selectStudents'
  | 'noneFound'
  | 'chooseClassChange'
  | 'chooseBatch'
  | 'streamMissing'
  | 'yearMissing'
  | 'batchMissing'
  | 'prnTaken'
  | 'prnRequired'
  | 'nameRequired'
  | 'streamRequired'
  | 'divisionRequired'
  | 'yearRequired'
  | 'failed';

export interface ActionState {
  ok: boolean;
  /** Why it failed: a message key under `students.error`. */
  error?: StudentActionError;
  /** The values that message takes. */
  values?: Record<string, string | number>;
  /** Set when passwords were issued: the token the slips download needs. */
  slipToken?: string;
  /** How many students the action touched. */
  count?: number;
  /** Set by the upload, so the screen can open step 2 for this job. */
  importJobId?: string;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const idList = z.array(z.string().min(1)).min(1);

function fail(error: StudentActionError, values?: Record<string, string | number>): ActionState {
  return {ok: false, error, values};
}

/** A refusal from the service, as a key the screen can translate. */
function refused(error: unknown): ActionState {
  if (error instanceof StudentError) return fail(error.code, error.values);
  throw error;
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
  if (!(file instanceof File) || file.size === 0) return fail('chooseFile');
  if (file.size > MAX_UPLOAD_BYTES) return fail('fileTooLarge');

  try {
    const job = await createImportJob(me.id, file.name, new Uint8Array(await file.arrayBuffer()));
    revalidatePath('/f/students');
    return {ok: true, importJobId: job.id};
  } catch (error) {
    // The reader's own words say what it choked on; they stay as they are.
    if (error instanceof UnreadableFileError)
      return fail('unreadableFile', {detail: error.message});
    throw error;
  }
}

export async function confirmImport(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await requireAction('students.manage');

  const jobId = String(formData.get('jobId') ?? '');
  if (!jobId) return fail('importGone');
  const updateExisting = formData.get('updateExisting') === 'on';

  try {
    const result = await commitImportJob(me.id, jobId, {updateExisting});

    // Nobody has seen these passwords yet, and after this they never can again.
    // The heading prints in the PDF, whose fonts are Latin-1 only (TODO.md),
    // so it stays English.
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
  } catch (error) {
    return refused(error);
  }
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
  if (!parsed.success) return fail('selectStudents');

  const issued = await resetPasswords(me.id, parsed.data);
  if (issued.length === 0) return fail('noneFound');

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
  if (!parsed.success) return fail('selectStudents');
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
  if (!parsed.success) return fail('selectStudents');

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
  if (!parsed.success) return fail('selectStudents');

  const streamCode = String(formData.get('streamCode') ?? '').trim();
  const division = String(formData.get('division') ?? '').trim();
  if (!streamCode && !division) return fail('chooseClassChange');

  try {
    const count = await setClassAndStream(me.id, parsed.data, {
      streamCode: streamCode || undefined,
      division: division || undefined,
    });
    revalidatePath('/f/students');
    return {ok: true, count};
  } catch (error) {
    return refused(error);
  }
}

export async function moveToBatchAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await requireAction('batches.manage');

  const parsed = idList.safeParse(formData.getAll('userId').map(String));
  if (!parsed.success) return fail('selectStudents');

  const batchId = String(formData.get('batchId') ?? '');
  if (!batchId) return fail('chooseBatch');

  try {
    const count = await moveToBatch(me.id, parsed.data, batchId);
    revalidatePath('/f/students');
    revalidatePath('/f/batches');
    return {ok: true, count};
  } catch (error) {
    return refused(error);
  }
}

/** Takes the selected students out of one batch (audited in the service). */
export async function removeFromBatchAction(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await requireAction('batches.manage');

  const parsed = idList.safeParse(formData.getAll('userId').map(String));
  if (!parsed.success) return fail('selectStudents');

  const batchId = String(formData.get('batchId') ?? '');
  if (!batchId) return fail('chooseBatch');

  const count = await removeFromBatch(me.id, batchId, parsed.data);
  revalidatePath('/f/students');
  revalidatePath('/f/batches');
  return {ok: true, count};
}

// ---------------------------------------------------------------------------
// One student
// ---------------------------------------------------------------------------

/** Which message a missing field gets, in the order the form asks for them. */
const REQUIRED: Record<string, StudentActionError> = {
  prn: 'prnRequired',
  fullName: 'nameRequired',
  streamCode: 'streamRequired',
  division: 'divisionRequired',
  academicYearLabel: 'yearRequired',
};

const newStudent = z.object({
  prn: z.string().trim().min(1),
  fullName: z.string().trim().min(1),
  streamCode: z.string().trim().min(1),
  division: z.string().trim().min(1),
  rollNo: z.string().trim().optional(),
  academicYearLabel: z.string().trim().min(1),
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
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return fail(REQUIRED[field] ?? 'failed');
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
    return {ok: true, count: 1, slipToken, values: {name: issued.fullName}};
  } catch (error) {
    return refused(error);
  }
}
