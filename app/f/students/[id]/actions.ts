'use server';

import {revalidatePath} from 'next/cache';
import {audit} from '@/lib/audit';
import {requireAction} from '@/lib/auth/current-user';
import {saveFacultyNote} from '@/lib/analytics/profile';

/**
 * Saving a teacher's private note (spec §14.2).
 *
 * Audited like every other write to a student record. The note's text is
 * deliberately NOT in the audit entry: it is a private remark about a child,
 * and an audit log a dozen people can read is not where it belongs. The row
 * records that it changed and who changed it, which is what an audit is for.
 */
export async function saveFacultyNoteAction(userId: string, note: string): Promise<{ok: boolean}> {
  const user = await requireAction('analytics.viewAll');

  await saveFacultyNote(userId, note);

  await audit({
    actorId: user.id,
    action: 'student.note',
    entity: 'StudentProfile',
    entityId: userId,
    after: {length: note.trim().length},
  });

  revalidatePath(`/f/students/${userId}`);
  return {ok: true};
}
