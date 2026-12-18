import {getFormatter, getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {systemStatus} from '@/lib/analytics/system';
import {recentServerErrors} from '@/lib/server-errors';
import type {Level} from '@/lib/health/checks';
import {SystemScreen, type SystemView, type Tone} from '@/components/admin/SystemScreen';

/** System health (spec §12.4 sidebar, Phase 2 §G4.3, D-135). */
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;

const TONE: Record<Level, Tone> = {ok: 'success', warn: 'warning', critical: 'error'};

export default async function SystemPage({
  searchParams,
}: {
  searchParams: Promise<{page?: string}>;
}) {
  await requireAction('settings.manage');
  const t = await getTranslations('system');
  const tBackups = await getTranslations('backups');
  const format = await getFormatter();
  const query = await searchParams;
  const requested = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1);

  const [status, firstErrors] = await Promise.all([
    systemStatus(),
    recentServerErrors(requested, PAGE_SIZE),
  ]);
  const pages = Math.max(1, Math.ceil(firstErrors.total / PAGE_SIZE));
  const page = Math.min(requested, pages);
  const errors = page === requested ? firstErrors : await recentServerErrors(page, PAGE_SIZE);

  const when = (date: Date | string | null | undefined) =>
    date
      ? format.dateTime(new Date(date), {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;
  const size = (bytes: number | null | undefined) => {
    if (bytes === null || bytes === undefined) return '—';
    const gb = bytes / 1024 ** 3;
    return gb >= 1
      ? `${format.number(gb, {maximumFractionDigits: 1})} GB`
      : `${format.number(bytes / 1024 ** 2, {maximumFractionDigits: 1})} MB`;
  };
  const percent = (value: number) => `${format.number(value, {maximumFractionDigits: 1})}%`;

  const {backup, resources, worker} = status;
  // The disk is measured now by this process; the watch's figure is the
  // fallback (same disk, up to 15 minutes old).
  const disk = status.diskNow ?? resources?.disk ?? null;
  const down = status.services.filter((service) => !service.up);

  const alerts: SystemView['alerts'] = [];
  if (down.length > 0) {
    alerts.push({
      key: 'down',
      title: t('alert.downTitle', {count: down.length}),
      body: t('alert.downBody', {
        services: down.map((service) => t(`service.${service.key}.label`)).join(', '),
      }),
    });
  }
  if (disk?.level === 'critical') {
    alerts.push({
      key: 'disk',
      title: t('alert.diskTitle', {percent: percent(disk.usedPercent)}),
      body: t('alert.diskBody'),
    });
  }
  if (!backup.ok) {
    alerts.push({
      key: 'backup',
      title: tBackups(`state.${backup.state}.title`),
      body: tBackups(`state.${backup.state}.body`),
    });
  }

  const view: SystemView = {
    version: status.version,
    checkedAt: when(status.checkedAt) ?? '',
    alerts,
    tiles: [
      {
        key: 'active',
        label: t('tile.active'),
        value: status.activeUsers === null ? '—' : format.number(status.activeUsers),
        note: t('tile.activeNote'),
        tone: status.activeUsers === null ? 'neutral' : 'success',
      },
      {
        key: 'live',
        label: t('tile.live'),
        value: format.number(status.liveExams.running),
        note: t('tile.liveNote', {lobby: status.liveExams.lobby}),
        tone: status.liveExams.running > 0 ? 'warning' : 'neutral',
      },
      {
        key: 'backup',
        label: t('tile.backup'),
        value: when(backup.lastSuccessAt) ?? t('tile.never'),
        note: backup.ok
          ? t('tile.backupOk', {hours: Math.round(backup.ageHours ?? 0)})
          : tBackups(`state.${backup.state}.title`),
        tone: backup.ok ? 'success' : 'error',
      },
      {
        key: 'version',
        label: t('tile.version'),
        value: status.version,
        note: t('tile.versionNote'),
        tone: 'neutral',
      },
    ],
    services: status.services.map((service) => ({
      key: service.key,
      label: t(`service.${service.key}.label`),
      up: service.up,
      detail:
        service.key === 'worker'
          ? worker.alive
            ? t('service.worker.seen', {seconds: worker.ageSeconds ?? 0})
            : t('service.worker.down')
          : service.up
            ? service.ms === null
              ? t(`service.${service.key}.what`)
              : `${t(`service.${service.key}.what`)} · ${t('ms', {ms: service.ms})}`
            : t(`service.${service.key}.downNote`),
    })),
    resources: [
      {
        key: 'disk',
        label: t('resource.disk'),
        value: disk ? percent(disk.usedPercent) : '—',
        note: disk
          ? t('resource.diskNote', {free: size(disk.freeBytes), total: size(disk.totalBytes)})
          : t('resource.unknown'),
        tone: disk ? TONE[disk.level] : 'neutral',
        badge: disk ? t(`level.${disk.level}`) : '',
      },
      {
        key: 'memory',
        label: t('resource.memory'),
        value: resources ? percent(resources.memory.usedPercent) : '—',
        note: resources
          ? t('resource.memoryNote', {
              available: size(resources.memory.availableBytes),
              total: size(resources.memory.totalBytes),
            })
          : t('resource.unknown'),
        tone: resources ? TONE[resources.memory.level] : 'neutral',
        badge: resources ? t(`level.${resources.memory.level}`) : '',
      },
      {
        key: 'database',
        label: t('resource.database'),
        value: size(resources?.databaseBytes),
        note: t('resource.databaseNote'),
        tone: 'neutral',
        badge: '',
      },
      {
        key: 'storage',
        label: t('resource.storage'),
        value: size(resources?.storageBytes),
        note: t('resource.storageNote'),
        tone: 'neutral',
        badge: '',
      },
    ],
    resourcesNote: resources
      ? status.resourcesStale
        ? t('resource.stale', {at: when(resources.at) ?? ''})
        : t('resource.checked', {at: when(resources.at) ?? ''})
      : t('resource.never'),
    errors: {
      rows: errors.rows.map((row) => ({
        id: row.id,
        at:
          format.dateTime(row.at, {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }) ?? '',
        service: row.service,
        route: row.method ? `${row.method} ${row.route}` : row.route,
        requestId: row.requestId ?? '—',
        digest: row.digest ?? '',
        message: row.message,
      })),
      total: errors.total,
      lastDay: errors.lastDay,
      page,
      pages,
    },
  };

  return <SystemScreen view={view} />;
}
