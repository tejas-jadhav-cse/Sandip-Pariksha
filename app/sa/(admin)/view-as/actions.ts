'use server';

import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {type ViewAsCandidate, findViewAsCandidate, startViewAs} from '@/lib/auth/view-as';
import type {ViewAsRefusal} from '@/lib/auth/view-as-policy';

/**
 * View as (spec §6, §12.4) — super admin only, by capability.
 *
 * Neither of these can run while a view-as is going on: they are writes as
 * far as the middleware is concerned, so a super admin has to Exit before
 * starting another.
 */

export type FindViewAsState =
  {ok: true; candidate: ViewAsCandidate} | {ok: false; messageKey: 'empty' | 'notFound'};

const loginId = z.string().trim().min(1).max(64);
const userId = z.string().trim().min(1).max(64);

/** Who a typed PRN or faculty ID belongs to, before anything starts. */
export async function findViewAsTargetAction(typed: string): Promise<FindViewAsState> {
  const me = await requireAction('user.impersonate');

  const parsed = loginId.safeParse(typed);
  if (!parsed.success) return {ok: false, messageKey: 'empty'};

  const candidate = await findViewAsCandidate(me, {loginId: parsed.data});
  return candidate ? {ok: true, candidate} : {ok: false, messageKey: 'notFound'};
}

export type StartViewAsState =
  {ok: true; href: string} | {ok: false; messageKey: ViewAsRefusal | 'failed'};

/** Starts viewing as the account; the browser then loads that person's home. */
export async function startViewAsAction(targetId: string): Promise<StartViewAsState> {
  await requireAction('user.impersonate');

  const parsed = userId.safeParse(targetId);
  if (!parsed.success) return {ok: false, messageKey: 'notFound'};

  const result = await startViewAs(parsed.data);
  return result.ok ? result : {ok: false, messageKey: result.reason};
}
