import {NextResponse} from 'next/server';
import {pingDatabase} from '@/lib/prisma';
import {readWorkerStatus} from '@/lib/worker-health';
import {readBackupStatus} from '@/lib/backup-status';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Liveness probe used by docker-compose healthchecks and the e2e smoke test.
 *
 * `ok` stays true while the web process itself is serving, so a database blip
 * does not take the container out of rotation mid-exam — the student's answers
 * are buffered client-side and flushed on reconnect (spec §10.2). The
 * dependency's own state is reported separately in `checks`.
 *
 * Redis and object storage join `checks` with the clients that need them (M2);
 * `/sa/health` (M10) is the operator-facing view.
 */
export async function GET() {
  const [database, worker, backup] = await Promise.all([
    pingDatabase(),
    readWorkerStatus(),
    readBackupStatus(),
  ]);

  return NextResponse.json(
    {
      ok: true,
      service: 'web',
      uptimeSeconds: Math.round(process.uptime()),
      checks: {database, worker: worker.alive, backup: backup.ok},
      // Reported rather than folded into `ok`: a stopped worker does not stop
      // the web process serving, and the lazy expiry covers the one thing
      // that would otherwise hurt a student (spec §10.2, D-55).
      worker,
      // Reported, never folded into `ok`: a missed backup must not mark the
      // web container unhealthy (deploy.sh would refuse to deploy the fix).
      // /api/health/backup is the one an uptime monitor watches (G3.4).
      backup: {
        state: backup.state,
        ageHours: backup.ageHours === null ? null : Math.round(backup.ageHours * 10) / 10,
        lastSuccessAt: backup.lastSuccessAt,
        offsite: backup.lastRun?.offsite ?? null,
      },
      at: new Date().toISOString(),
    },
    {headers: {'cache-control': 'no-store'}},
  );
}
