'use server';

import {revalidatePath} from 'next/cache';
import {requireAction} from '@/lib/auth/current-user';
import {
  type PaperDetails,
  PaperError,
  type PaperErrorCode,
  commitPaperUpload,
  deletePaper,
  setPaperPublished,
  updatePaperDetails,
} from '@/lib/papers/service';

/**
 * Everything the Papers screen posts (D-126). The workbook itself goes to
 * `/api/papers/import`; these are small, and each re-checks `papers.manage`.
 *
 * A refusal is a message key under `papers.error` (with its values), so the
 * Marathi screen says it in Marathi.
 */

export type PaperActionError =
  PaperErrorCode | 'titleRequired' | 'durationRange' | 'pyqYear' | 'failed';

export interface PaperActionState {
  ok: boolean;
  error?: PaperActionError;
  values?: Record<string, string | number>;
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
    if (error instanceof PaperError) return {ok: false, error: error.code, values: error.values};
    throw error;
  }
}

/** The details form's own checks, said in the teacher's language. */
function detailsProblem(details: PaperDetails): PaperActionError | null {
  if (details.title.trim() === '') return 'titleRequired';
  if (
    !Number.isInteger(details.durationMin) ||
    details.durationMin < 10 ||
    details.durationMin > 300
  ) {
    return 'durationRange';
  }
  if (details.kind === 'PYQ' && !/\b(19|20)\d{2}\b/.test(details.pyqYear ?? '')) return 'pyqYear';
  return null;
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
  const problem = detailsProblem(details);
  if (problem) return {ok: false, error: problem};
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
