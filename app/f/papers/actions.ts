'use server';

import {revalidatePath} from 'next/cache';
import {requireAction} from '@/lib/auth/current-user';
import {
  type PaperDetails,
  PaperError,
  commitPaperUpload,
  deletePaper,
  setPaperPublished,
  updatePaperDetails,
} from '@/lib/papers/service';

/**
 * Everything the Papers screen posts (D-126). The workbook itself goes to
 * `/api/papers/import`; these are small, and each re-checks `papers.manage`.
 */

export interface PaperActionState {
  ok: boolean;
  message?: string;
  paperId?: string;
  questions?: number;
}

async function run(work: () => Promise<PaperActionState>): Promise<PaperActionState> {
  try {
    const result = await work();
    revalidatePath('/f/papers');
    revalidatePath('/s/tests');
    return result;
  } catch (error) {
    if (error instanceof PaperError) return {ok: false, message: error.message};
    throw error;
  }
}

export async function createUploadedPaperAction(
  importId: string,
  inPractice: boolean,
): Promise<PaperActionState> {
  const me = await requireAction('papers.manage');
  return run(async () => {
    const created = await commitPaperUpload(me.id, importId, inPractice);
    revalidatePath('/f/questions');
    return {ok: true, paperId: created.paperId, questions: created.questions};
  });
}

export async function setPaperPublishedAction(
  id: string,
  published: boolean,
): Promise<PaperActionState> {
  const me = await requireAction('papers.manage');
  return run(async () => {
    await setPaperPublished(me.id, id, published);
    return {ok: true};
  });
}

export async function updatePaperDetailsAction(
  id: string,
  details: PaperDetails,
): Promise<PaperActionState> {
  const me = await requireAction('papers.manage');
  return run(async () => {
    await updatePaperDetails(me.id, id, details);
    return {ok: true};
  });
}

export async function deletePaperAction(id: string): Promise<PaperActionState> {
  const me = await requireAction('papers.manage');
  return run(async () => {
    await deletePaper(me.id, id);
    return {ok: true};
  });
}
