'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import type {ShortCell} from '@/lib/engine/paper';
import {
  type QuestionSummary,
  type SummarySlots,
  autoFillBuild,
  duplicateBuiltPaper,
  saveBuiltPaper,
  slotCandidates,
} from '@/lib/papers/build';
import {PaperError} from '@/lib/papers/errors';
import {setPaperPublished} from '@/lib/papers/service';
import type {PaperActionError} from '../actions';

/**
 * What the paper builder posts (spec §12.3). Each action re-checks
 * `papers.manage`, and the server decides everything that matters — which
 * questions may go where, whether the paper is complete, what a live paper
 * reserves — from the database, never from what the screen says.
 *
 * A refusal is a key under `papers.error`, so the screen says it in the
 * teacher's language.
 */

export type BuildActionState<T> =
  ({ok: true} & T) | {ok: false; error: PaperActionError; values?: Record<string, string | number>};

const slotsSchema = z.record(
  z.string().max(80),
  z.array(z.string().min(1).max(64).nullable()).max(40),
);

const workSchema = z.object({
  courseId: z.string().min(1).max(64),
  paperId: z.string().min(1).max(64).nullable(),
  kind: z.enum(['MODEL', 'LIVE']),
  slots: slotsSchema,
});

export type WorkPayload = z.infer<typeof workSchema>;

async function run<T>(work: () => Promise<T>): Promise<BuildActionState<T>> {
  try {
    return {ok: true, ...(await work())};
  } catch (error) {
    if (error instanceof PaperError) return {ok: false, error: error.code, values: error.values};
    throw error;
  }
}

function parsed<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> | null {
  const result = schema.safeParse(value);
  return result.success ? result.data : null;
}

/** Fills every empty slot from the bank, least seen first. */
export async function autoFillAction(
  payload: WorkPayload,
): Promise<BuildActionState<{slots: SummarySlots; shortCells: ShortCell[]}>> {
  const me = await requireAction('papers.manage');
  const input = parsed(workSchema, payload);
  if (!input) return {ok: false, error: 'failed'};
  return run(() => autoFillBuild(me.id, input));
}

/** The questions that may go into a slot of one cell. */
export async function candidatesAction(
  payload: WorkPayload & {cell: string},
): Promise<BuildActionState<{candidates: QuestionSummary[]}>> {
  const me = await requireAction('papers.manage');
  const input = parsed(workSchema.extend({cell: z.string().min(1).max(80)}), payload);
  if (!input) return {ok: false, error: 'failed'};
  return run(async () => ({candidates: await slotCandidates(me.id, input)}));
}

const saveSchema = workSchema.extend({
  title: z.string().max(400),
  durationMin: z.number(),
});

export type SavePayload = z.infer<typeof saveSchema>;

export interface SavedBuild {
  paperId: string;
  created: boolean;
  complete: boolean;
  shortCells: ShortCell[];
  published: boolean;
  /** Saved, but Publish was refused — why. */
  publishError?: PaperActionError;
  publishValues?: Record<string, string | number>;
}

/**
 * Saves the paper as a Draft, complete or not; with `publish`, then publishes
 * it (a live exam paper: makes it ready for Create live exam), which the
 * server refuses while any blueprint cell is short. The save stands either way.
 */
export async function saveBuiltPaperAction(
  payload: SavePayload,
  publish = false,
): Promise<BuildActionState<SavedBuild>> {
  const me = await requireAction('papers.manage');
  const input = parsed(saveSchema, payload);
  if (!input) return {ok: false, error: 'failed'};
  if (input.title.trim() === '') return {ok: false, error: 'titleRequired'};
  if (!Number.isInteger(input.durationMin) || input.durationMin < 10 || input.durationMin > 300) {
    return {ok: false, error: 'durationRange'};
  }

  const saved = await run(() => saveBuiltPaper(me.id, input));
  let result: BuildActionState<SavedBuild> = saved.ok ? {...saved, published: false} : saved;
  if (saved.ok && publish) {
    const published = await run(async () => {
      await setPaperPublished(me.id, saved.paperId, true);
      return {};
    });
    result = published.ok
      ? {...saved, published: true}
      : {
          ...saved,
          published: false,
          publishError: published.error,
          publishValues: published.values,
        };
  }

  revalidatePath('/f/papers');
  revalidatePath('/f/live/new');
  revalidatePath('/s/tests');
  return result;
}

/** A Draft copy of a built paper, to change what can no longer change in place. */
export async function duplicateBuiltPaperAction(
  paperId: string,
  title: string,
): Promise<BuildActionState<{paperId: string}>> {
  const me = await requireAction('papers.manage');
  const input = parsed(
    z.object({paperId: z.string().min(1).max(64), title: z.string().min(1).max(400)}),
    {paperId, title},
  );
  if (!input) return {ok: false, error: 'failed'};
  const result = await run(async () => {
    const copy = await duplicateBuiltPaper(me.id, input.paperId, input.title.slice(0, 200));
    return {paperId: copy.paperId};
  });
  revalidatePath('/f/papers');
  return result;
}
