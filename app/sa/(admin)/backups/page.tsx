import {getFormatter} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {backupRequested} from '@/lib/analytics/backups';
import {readBackupStatus} from '@/lib/backup-status';
import {storedBytes} from '@/lib/s3';
import {BackupsScreen, type BackupsView} from '@/components/admin/BackupsScreen';
import {requestBackupAction} from './actions';

/** Backups and export (spec §12.4, Phase 2 §G3). */
export const dynamic = 'force-dynamic';

export default async function BackupsPage() {
  await requireAction('settings.manage');
  const format = await getFormatter();

  const [status, requested, storage] = await Promise.all([
    readBackupStatus(),
    backupRequested(),
    storedBytes(),
  ]);

  const when = (iso: string | null | undefined) =>
    iso
      ? format.dateTime(new Date(iso), {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;
  const mb = (bytes: number | null | undefined) =>
    bytes === null || bytes === undefined
      ? '—'
      : `${format.number(bytes / 1024 / 1024, {maximumFractionDigits: 1})} MB`;

  const view: BackupsView = {
    state: status.state,
    ageHours: status.ageHours === null ? null : Math.round(status.ageHours),
    lastSuccessAt: when(status.lastSuccessAt),
    requested,
    storageMb: mb(storage),
    lastRun: status.lastRun
      ? {
          at: when(status.lastRun.at) ?? '',
          ok: status.lastRun.ok,
          tag: status.lastRun.tag,
          snapshot: status.lastRun.snapshot,
          durationS: status.lastRun.durationS,
          databaseMb: mb(status.lastRun.dbBytes),
          addedMb: mb(status.lastRun.addedBytes),
          offsite: status.lastRun.offsite,
          error: status.lastRun.error,
        }
      : null,
    verify: status.lastVerify
      ? {
          at: when(status.lastVerify.at) ?? '',
          ok: status.lastVerify.ok,
          snapshot: status.lastVerify.snapshot,
          durationS: status.lastVerify.durationS,
          checks: status.lastVerify.checks,
        }
      : null,
    snapshots: status.snapshots.map((snapshot) => ({
      id: snapshot.id,
      at: when(snapshot.time) ?? snapshot.time,
      tag: snapshot.tags.join(', '),
      size: mb(snapshot.bytes),
    })),
  };

  return <BackupsScreen view={view} runNow={requestBackupAction} />;
}
