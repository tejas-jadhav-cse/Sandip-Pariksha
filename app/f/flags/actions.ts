'use server';

import {requireAction} from '@/lib/auth/current-user';
import {reviewFlag, reviewFlags} from '@/lib/analytics/flags';
import {forgetFacultyNavCounts} from '@/lib/faculty/nav-counts';

/**
 * Marking integrity events reviewed, with a note (spec §11, §12.3). The
 * sidebar's unreviewed-flags badge is told at once, rather than catching up
 * in thirty seconds.
 */
export async function reviewFlagAction(id: string, note: string): Promise<{ok: boolean}> {
  const user = await requireAction('integrity.review');
  const result = await reviewFlag(user, id, note);
  if (result.ok) forgetFacultyNavCounts();
  return result;
}

/** Every unreviewed event of one student's paper, with one note. */
export async function reviewFlagsAction(
  ids: string[],
  note: string,
): Promise<{ok: boolean; count: number}> {
  const user = await requireAction('integrity.review');
  const result = await reviewFlags(user, ids, note);
  if (result.count > 0) forgetFacultyNavCounts();
  return result;
}
