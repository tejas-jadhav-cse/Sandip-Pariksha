'use server';

import {PubStatus} from '@prisma/client';
import {revalidatePath} from 'next/cache';
import {requireAction} from '@/lib/auth/current-user';
import {
  ContentUploadError,
  type BulkReport,
  deleteArchived,
  setAllowDownload,
  setContentStatus,
} from '@/lib/content/service';

/**
 * What the content manager changes about a file it already has (spec §12.3).
 *
 * The files themselves arrive through `/api/content/upload` and
 * `/api/content/bulk`: spec §0.8 puts uploads in route handlers, and a server
 * action's body is capped at a couple of megabytes, which no real chapter's
 * notes respect.
 *
 * `content.manage` is re-checked on every one of these. The layout guard
 * decides what renders; a server action is its own entry point (spec §16).
 */

export interface ContentActionState {
  ok: boolean;
  message?: string;
  /** Set by a single upload, so the screen can point at the new file. */
  itemId?: string;
  replaced?: boolean;
  /** Set by the bulk ZIP upload. */
  report?: BulkReport;
}

function fail(message: string): ContentActionState {
  return {ok: false, message};
}

export async function setContentStatusAction(
  _previous: ContentActionState,
  formData: FormData,
): Promise<ContentActionState> {
  const me = await requireAction('content.manage');

  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');
  if (!id) return fail('That file is no longer there');
  if (
    status !== PubStatus.PUBLISHED &&
    status !== PubStatus.ARCHIVED &&
    status !== PubStatus.DRAFT
  ) {
    return fail('That is not a status');
  }

  try {
    await setContentStatus(me.id, id, status);
    revalidatePath('/f/content');
    return {ok: true, itemId: id};
  } catch (error) {
    if (error instanceof ContentUploadError) return fail(error.message);
    throw error;
  }
}

export async function setAllowDownloadAction(
  _previous: ContentActionState,
  formData: FormData,
): Promise<ContentActionState> {
  const me = await requireAction('content.manage');

  const id = String(formData.get('id') ?? '');
  if (!id) return fail('That file is no longer there');

  try {
    await setAllowDownload(me.id, id, formData.get('allowDownload') === 'true');
    revalidatePath('/f/content');
    return {ok: true, itemId: id};
  } catch (error) {
    if (error instanceof ContentUploadError) return fail(error.message);
    throw error;
  }
}

export async function deleteArchivedAction(
  _previous: ContentActionState,
  formData: FormData,
): Promise<ContentActionState> {
  const me = await requireAction('content.manage');

  const id = String(formData.get('id') ?? '');
  if (!id) return fail('That file is no longer there');

  try {
    await deleteArchived(me.id, id);
    revalidatePath('/f/content');
    return {ok: true};
  } catch (error) {
    if (error instanceof ContentUploadError) return fail(error.message);
    throw error;
  }
}
