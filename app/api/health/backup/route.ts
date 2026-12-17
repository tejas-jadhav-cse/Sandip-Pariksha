import {NextResponse} from 'next/server';
import {STALE_AFTER_HOURS, readBackupStatus} from '@/lib/backup-status';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * For the external uptime monitor (Phase 2 §G3.4, §G4.2): 200 while the last
 * backup succeeded and is under 26 hours old, 503 otherwise. Kept apart from
 * /api/health, which Docker and deploy.sh use and which must stay 200 when
 * only the backup is late.
 *
 * Unauthenticated on purpose — a monitor cannot sign in — so it says only the
 * state and the age, nothing about what is in the backup.
 */
export async function GET() {
  const status = await readBackupStatus();
  return NextResponse.json(
    {
      ok: status.ok,
      state: status.state,
      ageHours: status.ageHours === null ? null : Math.round(status.ageHours * 10) / 10,
      staleAfterHours: STALE_AFTER_HOURS,
    },
    {status: status.ok ? 200 : 503, headers: {'cache-control': 'no-store'}},
  );
}
