import {getFormatter, getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {lastBackupAt, listBackups} from '@/lib/analytics/backups';
import {prisma} from '@/lib/prisma';
import {BackupsScreen, type BackupsView} from '@/components/admin/BackupsScreen';
import {requestBackupAction} from './actions';

/** Backups and export (spec §12.4, §19). */
export const dynamic = 'force-dynamic';

export default async function BackupsPage() {
  await requireAction('settings.manage');
  const t = await getTranslations('backups');
  const format = await getFormatter();

  const [files, last, storage] = await Promise.all([
    listBackups(),
    lastBackupAt(),
    prisma.contentItem.aggregate({_sum: {sizeBytes: true}}),
  ]);

  const mb = (bytes: number) =>
    `${format.number(bytes / 1024 / 1024, {maximumFractionDigits: 1})} MB`;

  const view: BackupsView = {
    lastBackupAt: last
      ? format.dateTime(last, {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null,
    backupAgeHours: last ? Math.round((Date.now() - last.getTime()) / 3600_000) : null,
    files: files.map((file) => ({
      name: file.name,
      sizeMb: mb(file.sizeBytes),
      at: format.dateTime(file.at, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
    })),
    storageMb: mb(storage._sum.sizeBytes ?? 0),
    canRunNow: true,
  };

  void t;
  return <BackupsScreen view={view} runNow={requestBackupAction} />;
}
