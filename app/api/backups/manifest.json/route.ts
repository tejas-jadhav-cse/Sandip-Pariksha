import {auditExport, userForAction} from '@/lib/http';
import {readBackupStatus} from '@/lib/backup-status';
import {prisma} from '@/lib/prisma';
import {storedBytes} from '@/lib/s3';

/**
 * What a restore would need (spec §12.4, §19, Phase 2 §G3).
 *
 * Not the backup itself: that stays encrypted in the restic repositories.
 * This is the inventory — which snapshots exist, when, how the last run and
 * the last restore check went, and what the database holds now — so an
 * operator can tell before they start whether the snapshot they are about to
 * restore is the one they want.
 */

export async function GET(): Promise<Response> {
  const {user, refusal} = await userForAction('settings.manage');
  if (refusal) return refusal;

  const [backup, students, questions, attempts, bytes] = await Promise.all([
    readBackupStatus(),
    prisma.studentProfile.count(),
    prisma.question.count(),
    prisma.attempt.count(),
    storedBytes(),
  ]);

  const manifest = {
    at: new Date().toISOString(),
    backup: {
      state: backup.state,
      lastSuccessAt: backup.lastSuccessAt,
      lastRun: backup.lastRun,
      lastVerify: backup.lastVerify,
      snapshots: backup.snapshots,
    },
    database: {students, questions, attempts},
    // Everything in object storage: roadmaps, question images, papers.
    uploads: {bytes},
  };

  await auditExport(user, 'backup-manifest.json', 'Setting', null);

  return new Response(JSON.stringify(manifest, null, 2), {
    headers: {
      'content-type': 'application/json',
      'content-disposition': `attachment; filename="backup-manifest-${manifest.at.slice(0, 10)}.json"`,
      'cache-control': 'no-store',
    },
  });
}
