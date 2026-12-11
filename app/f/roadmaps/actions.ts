'use server';

import {revalidatePath} from 'next/cache';
import {requireAction} from '@/lib/auth/current-user';
import {applySeed, planSeed} from '@/lib/roadmaps/seed-service';
import type {SeedPlan, SeedResult} from '@/lib/roadmaps/seed-service';

/**
 * Seeding a chapter's syllabus from its roadmap (M10A §7A).
 *
 * Two actions, because it is two decisions: show a teacher what would change,
 * then write it when they say so. A chapter carries a question bank and a
 * year of student answers — the one thing worse than making somebody confirm
 * is rewriting that behind their back.
 */

export async function previewSeed(
  chapterId: string,
): Promise<{ok: true; plan: SeedPlan} | {ok: false; message: string}> {
  await requireAction('roadmaps.manage');
  const plan = await planSeed(chapterId);
  return plan
    ? {ok: true, plan}
    : {ok: false, message: 'That chapter has no live roadmap to read a syllabus from.'};
}

export async function confirmSeed(
  chapterId: string,
): Promise<{ok: true; result: SeedResult} | {ok: false; message: string}> {
  const me = await requireAction('roadmaps.manage');
  const result = await applySeed(me.id, chapterId);
  if (!result) return {ok: false, message: 'That chapter has no live roadmap any more.'};

  revalidatePath('/f/roadmaps');
  revalidatePath('/f/content');
  return {ok: true, result};
}
