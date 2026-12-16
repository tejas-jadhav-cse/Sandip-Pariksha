'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import type {Blueprint} from '@/lib/engine/blueprint';
import {UnreadableFileError} from '@/lib/importers/table';
import {
  activateVersion,
  commitSyllabusImport,
  createSyllabusImport,
  saveBlueprint,
  setStandardLive,
} from '@/lib/syllabus/service';

/**
 * Everything the super admin's syllabus screen posts (spec §12.4, §13.1).
 *
 * Each action re-checks `syllabus.manage` before it touches anything: the
 * layout guard decides what renders, not what a POST may do (spec §16).
 */

export interface SyllabusActionState {
  ok: boolean;
  message?: string;
  /** Set by the upload, so the screen can open the review for this job. */
  importJobId?: string;
  /** Set when a draft version was created. */
  versionId?: string;
  count?: number;
}

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function fail(message: string): SyllabusActionState {
  return {ok: false, message};
}

export async function uploadSyllabusFile(
  _previous: SyllabusActionState,
  formData: FormData,
): Promise<SyllabusActionState> {
  const me = await requireAction('syllabus.manage');

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return fail('Choose a CSV or Excel file first');
  if (file.size > MAX_UPLOAD_BYTES) return fail('That file is larger than 5 MB');

  try {
    const job = await createSyllabusImport(
      me.id,
      file.name,
      new Uint8Array(await file.arrayBuffer()),
    );
    revalidatePath('/sa/syllabus');
    return {ok: true, importJobId: job.id};
  } catch (error) {
    if (error instanceof UnreadableFileError) return fail(error.message);
    throw error;
  }
}

const draft = z.object({
  jobId: z.string().min(1),
  label: z
    .string()
    .trim()
    .min(1, 'Give the version a label, such as 2027-28')
    .max(40, 'That label is too long'),
});

export async function createDraftVersion(
  _previous: SyllabusActionState,
  formData: FormData,
): Promise<SyllabusActionState> {
  const me = await requireAction('syllabus.manage');

  const parsed = draft.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? 'Check the details and try again');
  }

  try {
    const result = await commitSyllabusImport(me.id, parsed.data.jobId, {
      label: parsed.data.label,
    });
    revalidatePath('/sa/syllabus');
    return {ok: true, versionId: result.versionId, count: result.concepts};
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That version could not be created');
  }
}

export async function activateVersionAction(
  _previous: SyllabusActionState,
  formData: FormData,
): Promise<SyllabusActionState> {
  const me = await requireAction('syllabus.manage');

  const versionId = String(formData.get('versionId') ?? '');
  if (!versionId) return fail('Choose a version');

  try {
    await activateVersion(me.id, versionId);
    revalidatePath('/sa/syllabus');
    revalidatePath('/f/questions');
    return {ok: true, versionId};
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That version could not be activated');
  }
}

export async function setStandardLiveAction(
  _previous: SyllabusActionState,
  formData: FormData,
): Promise<SyllabusActionState> {
  const me = await requireAction('syllabus.manage');

  const standard = Number(formData.get('standard'));
  if (!Number.isInteger(standard)) return fail('Choose a standard');
  const isLive = formData.get('isLive') === 'true';

  try {
    await setStandardLive(me.id, standard, isLive);
    revalidatePath('/sa/syllabus');
    return {ok: true};
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That switch could not be saved');
  }
}

/**
 * Saves a blueprint matrix.
 *
 * The matrix arrives as JSON rather than as form fields: it is a chapter ×
 * section grid, and flattening it into `matrix[SCI-3][Q4]` names would only
 * move the parsing somewhere harder to read. It is validated in
 * `saveBlueprint` before anything is written (spec §2.6).
 */
export async function saveBlueprintAction(
  _previous: SyllabusActionState,
  formData: FormData,
): Promise<SyllabusActionState> {
  const me = await requireAction('syllabus.manage');

  const streamId = String(formData.get('streamId') ?? '');
  const versionId = String(formData.get('versionId') ?? '');
  if (!streamId || !versionId) return fail('That blueprint could not be found');

  let blueprint: Blueprint;
  try {
    blueprint = JSON.parse(String(formData.get('blueprint') ?? '')) as Blueprint;
  } catch {
    return fail('That blueprint could not be read');
  }

  try {
    await saveBlueprint(me.id, streamId, versionId, blueprint);
    revalidatePath('/sa/syllabus');
    return {ok: true};
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That blueprint could not be saved');
  }
}
