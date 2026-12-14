'use server';

import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {requireUser} from '@/lib/auth/current-user';
import {requestContext} from '@/lib/auth/session';
import {normaliseExamCode} from '@/lib/live/code-format';
import {ACK_COOKIE, resolveJoinCode} from '@/lib/live/join';

/** v2 §5: a typed code, checked on the server and rate-limited. */
export async function joinLiveAction(
  typed: string,
): Promise<{ok: true; href: string} | {ok: false; reason: 'nomatch' | 'started' | 'limited'}> {
  const user = await requireUser('/s/live');
  const {ip} = await requestContext();
  const outcome = await resolveJoinCode(user, String(typed ?? '').slice(0, 40), ip);
  return outcome.ok ? {ok: true, href: outcome.href} : outcome;
}

/**
 * "I have read and will follow these instructions" → the lobby.
 *
 * The code is checked again here: the checkbox is a page, and a page is not
 * a permission.
 */
export async function acknowledgeInstructionsAction(formData: FormData): Promise<void> {
  const user = await requireUser('/s/live');
  if (formData.get('agree') !== 'on') redirect(`/s/live`);

  const {ip} = await requestContext();
  const outcome = await resolveJoinCode(user, String(formData.get('code') ?? ''), ip);
  if (!outcome.ok) {
    redirect(`/s/live?code=${encodeURIComponent(normaliseExamCode(String(formData.get('code') ?? '')))}&error=${outcome.reason}`);
  }

  (await cookies()).set(ACK_COOKIE, outcome.code, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/s/live',
    maxAge: 6 * 3600,
  });
  redirect(`/s/live/${outcome.code}`);
}
