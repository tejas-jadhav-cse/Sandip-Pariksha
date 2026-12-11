import {userForAction} from '@/lib/http';
import {lastBackupAt, listBackups, BACKUP_DIR} from '@/lib/analytics/backups';
import {prisma} from '@/lib/prisma';

/**
 * What a restore would need (spec §12.4, §19).
 *
 * Not the backup itself: a database dump is gigabytes and belongs on the
 * server's own volume, not down a browser connection. This is the inventory —
 * which dumps exist, how big, when, and what the database held at the time —
 * so an operator can tell before they start whether the file they are about
 * to restore is the one they want.
 */

export async function GET(): Promise<Response> {
  const {refusal} = await userForAction('settings.manage');
  if (refusal) return refusal;

  const [files, last, students, questions, attempts, content] = await Promise.all([
    listBackups(),
    lastBackupAt(),
    prisma.studentProfile.count(),
    prisma.question.count(),
    prisma.attempt.count(),
    prisma.contentItem.aggregate({_count: {_all: true}, _sum: {sizeBytes: true}}),
  ]);

  const manifest = {
    at: new Date().toISOString(),
    backupDir: BACKUP_DIR,
    lastBackupAt: last?.toISOString() ?? null,
    files: files.map((file) => ({
      name: file.name,
      sizeBytes: file.sizeBytes,
      at: file.at.toISOString(),
    })),
    database: {students, questions, attempts},
    uploads: {files: content._count._all, bytes: content._sum.sizeBytes ?? 0},
  };

  return new Response(JSON.stringify(manifest, null, 2), {
    headers: {
      'content-type': 'application/json',
      'content-disposition': `attachment; filename="backup-manifest-${manifest.at.slice(0, 10)}.json"`,
      'cache-control': 'no-store',
    },
  });
}
