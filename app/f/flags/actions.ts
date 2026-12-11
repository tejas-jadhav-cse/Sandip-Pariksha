'use server';

import {requireAction} from '@/lib/auth/current-user';
import {reviewFlag} from '@/lib/analytics/flags';

/** Marking an integrity event reviewed, with a note (spec §11, §12.3). */
export async function reviewFlagAction(id: string, note: string): Promise<{ok: boolean}> {
  const user = await requireAction('integrity.review');
  return reviewFlag(user, id, note);
}
