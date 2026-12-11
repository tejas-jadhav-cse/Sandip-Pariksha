'use server';

import {revalidatePath} from 'next/cache';
import {audit} from '@/lib/audit';
import {requireAction} from '@/lib/auth/current-user';
import {requestBackup} from '@/lib/analytics/backups';

/** Asks the backup container for a dump on its next pass (spec §19). */
export async function requestBackupAction(): Promise<{ok: boolean; message?: string}> {
  const user = await requireAction('settings.manage');

  await requestBackup();
  await audit({
    actorId: user.id,
    action: 'backup.request',
    entity: 'Setting',
    entityId: 'backup.requestedAt',
  });

  revalidatePath('/sa/backups');
  return {ok: true};
}
