import {prisma} from '../prisma';
import {recordBackup} from './health';

/**
 * Backups (spec §12.4 `/sa/backups`, Phase 2 §G3).
 *
 * Taking a backup is the `backup` container's job (docker/backup/), never a
 * `pg_dump` spawned by the web process. What the container did is read from
 * lib/backup-status.ts; this module only asks it for one more.
 *
 * On demand: a marker the container picks up within half a minute, which
 * keeps one program responsible for every backup.
 */

const REQUEST_KEY = 'backup.requestedAt';

/** Asks the backup container for a backup on its next pass. */
export async function requestBackup(): Promise<void> {
  const at = new Date().toISOString();
  await prisma.setting.upsert({
    where: {key: REQUEST_KEY},
    create: {key: REQUEST_KEY, value: at},
    update: {value: at},
  });
}

/** True while a request is waiting to be picked up. */
export async function backupRequested(): Promise<boolean> {
  return (await prisma.setting.count({where: {key: REQUEST_KEY}})) > 0;
}

export {recordBackup};
