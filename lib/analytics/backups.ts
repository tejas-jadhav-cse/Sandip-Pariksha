import {readdir, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {prisma} from '../prisma';
import {logger} from '../logger';
import {recordBackup} from './health';

/**
 * Backups (spec §12.4 `/sa/backups`, §19).
 *
 * The nightly dump is the `backup` container's job (docker/backup.sh), which
 * writes into a volume this process can read. This module only reports what
 * is there and records when one last finished.
 *
 * Taking one on demand from a browser is deliberately NOT a `pg_dump` spawned
 * by the web process: it would need the database client installed in the web
 * image, run as whatever user that container is, and write into a volume the
 * web app otherwise never touches. Instead it writes a marker the cron
 * container picks up on its next minute, which keeps one program responsible
 * for backups.
 */

export const BACKUP_DIR = process.env.BACKUP_DIR ?? '/backups';
const REQUEST_KEY = 'backup.requestedAt';

export interface BackupFile {
  name: string;
  sizeBytes: number;
  at: Date;
}

export async function listBackups(): Promise<BackupFile[]> {
  try {
    const names = await readdir(BACKUP_DIR);
    const files: BackupFile[] = [];

    for (const name of names) {
      if (!name.endsWith('.sql.gz') && !name.endsWith('.tar.gz')) continue;
      try {
        const info = await stat(join(BACKUP_DIR, name));
        files.push({name, sizeBytes: info.size, at: info.mtime});
      } catch {
        // A file that vanished between readdir and stat is one the cron
        // container rotated out; it is not an error worth a page.
      }
    }

    return files.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 30);
  } catch (error: unknown) {
    // No volume mounted (every development machine): an empty list, not a
    // crash. The page says "no backups yet", which is the truth there.
    logger.debug('backups.unreadable', {
      dir: BACKUP_DIR,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

export async function lastBackupAt(): Promise<Date | null> {
  const row = await prisma.setting.findUnique({where: {key: 'backup.lastAt'}});
  if (!row || typeof row.value !== 'string') return null;
  const at = new Date(row.value);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** Asks the cron container for a backup on its next pass. */
export async function requestBackup(): Promise<void> {
  const at = new Date().toISOString();
  await prisma.setting.upsert({
    where: {key: REQUEST_KEY},
    create: {key: REQUEST_KEY, value: at},
    update: {value: at},
  });
}

export {recordBackup};
