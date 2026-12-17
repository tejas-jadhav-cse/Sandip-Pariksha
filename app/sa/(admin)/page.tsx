import {getFormatter, getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {systemHealth} from '@/lib/analytics/health';
import {readBackupStatus} from '@/lib/backup-status';
import {HealthScreen, type HealthView} from '@/components/admin/HealthScreen';

/**
 * The super admin's overview (spec §12.4 `/sa`).
 *
 * The spec's route table has one page here and describes it as the health
 * tiles; the sidebar calls it Overview. One page, one nav entry — a separate
 * /sa/health would be the same four tiles under a second name.
 */
export const dynamic = 'force-dynamic';

export default async function SuperAdminOverviewPage() {
  await requireAction('settings.manage');
  const t = await getTranslations('health');
  const format = await getFormatter();

  const [health, backup] = await Promise.all([systemHealth(), readBackupStatus()]);
  const tBackups = await getTranslations('backups');

  const mb = (bytes: number | null) =>
    bytes === null ? '—' : `${format.number(bytes / 1024 / 1024, {maximumFractionDigits: 1})} MB`;

  const view: HealthView = {
    tiles: [
      {
        key: 'online',
        label: t('tile.online'),
        value: t('tile.onlineValue', {count: health.onlineNow}),
        ok: true,
      },
      {
        key: 'live',
        label: t('tile.live'),
        value: t('tile.liveValue', {count: health.liveExamsRunning}),
        ok: true,
      },
      {key: 'storage', label: t('tile.storage'), value: mb(health.storageBytes), ok: true},
      {
        key: 'backup',
        label: t('tile.backup'),
        value: health.lastBackupAt
          ? format.dateTime(health.lastBackupAt, {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })
          : t('tile.neverBackedUp'),
        // Red when the last backup failed or is over 26 hours old (G3.4):
        // the one tile whose bad state is silent until the day it matters.
        ok: backup.ok,
      },
    ],
    services: health.services.map((service) => ({
      key: service.key,
      label: t(`service.${service.key}`),
      up: service.up,
      detail: service.detail,
    })),
    counts: [
      {key: 'students', label: t('count.students'), value: health.counts.students},
      {key: 'faculty', label: t('count.faculty'), value: health.counts.faculty},
      {key: 'questions', label: t('count.questions'), value: health.counts.questions},
      {key: 'attempts', label: t('count.attempts'), value: health.counts.attempts},
    ],
    backupAlert: backup.ok
      ? null
      : {
          title: tBackups(`state.${backup.state}.title`),
          body:
            backup.state === 'failed' && backup.lastRun?.error
              ? `${tBackups('state.failed.body')} ${backup.lastRun.error}`
              : tBackups(`state.${backup.state}.body`),
        },
    workerNote: health.worker.alive
      ? t('workerAlive', {seconds: health.worker.ageSeconds ?? 0})
      : t('workerDown'),
  };

  return <HealthScreen view={view} />;
}
