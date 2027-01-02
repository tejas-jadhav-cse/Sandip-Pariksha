'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {SECTION_CODES, type SectionCode} from '@/lib/engine/blueprint';
import {isMix} from '@/lib/engine/difficulty';
import {COUNT_LIMIT} from '@/lib/engine/paper';
import {type GenerateOutcome, generatePaper} from '@/lib/papers/generate';
import {
  type PaperDetails,
  PaperError,
  type PaperErrorCode,
  deletePaper,
  setPaperPublished,
  updatePaperDetails,
} from '@/lib/papers/service';

/**
 * Everything the Papers screen posts (D-126), and the paper generator both it
 * and Create live exam use (D-171). Each re-checks `papers.manage`.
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
}

function papersChanged(): void {
  revalidatePath('/f/papers');
  revalidatePath('/f/live/new');
  revalidatePath('/s/tests');
}

async function run(work: () => Promise<PaperActionState>): Promise<PaperActionState> {
  try {
    const result = await work();
    papersChanged();
    return result;
  } catch (error) {
    if (error instanceof PaperError) return {ok: false, error: error.code, values: error.values};
    throw error;
  }
}

const recipe = z.object({
  courseId: z.string().min(1).max(64),
  kind: z.enum(['MODEL', 'LIVE']),
  title: z.string().max(200),
  chapterCodes: z.array(z.string().min(1).max(40)).min(1).max(40),
  counts: z
    .partialRecord(z.enum(SECTION_CODES), z.number().int().min(0))
    .refine((counts) =>
      Object.entries(counts).every(([code, count]) => count <= COUNT_LIMIT[code as SectionCode]),
    )
    .nullable(),
  shortAttempt: z.number().int().min(1).max(COUNT_LIMIT.Q7).nullable(),
  durationMin: z.number().int().min(5).max(600).nullable(),
  mix: z.object({EASY: z.number(), MEDIUM: z.number(), HARD: z.number()}).refine(isMix).nullable(),
  replaces: z.string().min(1).max(64).nullish(),
});

export type GeneratePayload = z.infer<typeof recipe>;
export type GenerateResult =
  GenerateOutcome | {ok: false; error: PaperActionError; values?: Record<string, string | number>};

/** Draws a paper from the question bank; "Generate again" replaces an unused one. */
export async function generatePaperAction(payload: GeneratePayload): Promise<GenerateResult> {
  const me = await requireAction('papers.manage');
  const input = recipe.safeParse(payload);
  if (!input.success) return {ok: false, error: 'failed'};

  try {
    const outcome = await generatePaper(me.id, input.data);
    if (outcome.ok && outcome.replaced) {
      // Used in the seconds since it was looked up: then it simply stays.
      await deletePaper(me.id, outcome.replaced).catch((error: unknown) => {
        if (!(error instanceof PaperError)) throw error;
      });
    }
    if (outcome.ok) papersChanged();
    return outcome;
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
    details.durationMin < 5 ||
    details.durationMin > 600
  ) {
    return 'durationRange';
  }
  if (details.kind === 'PYQ' && !/\b(19|20)\d{2}\b/.test(details.pyqYear ?? '')) return 'pyqYear';
  return null;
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
