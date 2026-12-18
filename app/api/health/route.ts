import {NextResponse} from 'next/server';
import {pingDatabase} from '@/lib/prisma';
import {pingRedis} from '@/lib/redis';
import {pingS3} from '@/lib/s3';
import {readWorkerStatus} from '@/lib/worker-health';
import {readBackupStatus} from '@/lib/backup-status';
import {
  diskCheck,
  diskUsage,
  healthBody,
  healthHttpStatus,
  isStrict,
  timed,
} from '@/lib/health/checks';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The web app's health (spec M0, Phase 2 §G4.1, D-135).
 *
 * `ok` stays true while the web process itself is serving, and the response
 * stays 200, so a database blip does not take the container out of rotation
 * mid-exam — the student's answers are buffered client-side and flushed on
 * reconnect (spec §10.2). Docker's health check and deploy.sh read it that
 * way.
 *
 * `status` says what the dependencies are doing (lib/health/checks.ts), and
 * `?strict=1` turns a `down` status into a 503 for an uptime monitor.
 * /api/health/backup is the separate address that fails on a stale backup.
 *
 * Nothing here names a host, a path or an error message: this is a public
 * address, and it says only whether each part works.
 */
export async function GET(request: Request) {
  const [database, redis, storage, worker, backup, disk] = await Promise.all([
    timed(pingDatabase),
    timed(pingRedis),
    timed(pingS3),
    readWorkerStatus(),
    readBackupStatus(),
    diskUsage(),
  ]);

  const body = healthBody(
    'web',
    {
      database,
      redis,
      storage,
      // A stopped worker stops nothing a student is doing right now — the
      // web process expires overdue papers itself (D-55) — so it warns.
      worker: {ok: worker.alive, severity: 'warning', ageSeconds: worker.ageSeconds},
      backup: {
        ok: backup.ok,
        severity: 'warning',
        state: backup.state,
        ageHours: backup.ageHours === null ? null : Math.round(backup.ageHours * 10) / 10,
      },
      disk: diskCheck(disk),
    },
    {
      // Kept from before G4 for anything that reads them.
      worker,
      backup: {
        state: backup.state,
        ageHours: backup.ageHours === null ? null : Math.round(backup.ageHours * 10) / 10,
        lastSuccessAt: backup.lastSuccessAt,
        offsite: backup.lastRun?.offsite ?? null,
      },
    },
  );

  return NextResponse.json(body, {
    status: healthHttpStatus(body, isStrict(request.url)),
    headers: {'cache-control': 'no-store'},
  });
}
