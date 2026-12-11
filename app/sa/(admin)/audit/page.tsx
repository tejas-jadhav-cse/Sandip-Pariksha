import {getFormatter} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {auditPage} from '@/lib/analytics/audit';
import {AuditScreen, type AuditView} from '@/components/admin/AuditScreen';

/** The audit log (spec §12.4). */
export const dynamic = 'force-dynamic';

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{entity?: string; action?: string; from?: string; to?: string}>;
}) {
  await requireAction('settings.manage');
  const format = await getFormatter();
  const query = await searchParams;

  const page = await auditPage({
    entity: query.entity || undefined,
    action: query.action || undefined,
    from: parseDay(query.from),
    to: parseDay(query.to, true),
  });

  const view: AuditView = {
    rows: page.rows.map((row) => ({
      id: row.id,
      at: format.dateTime(row.at, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      actorName: row.actor?.name ?? '—',
      actorLogin: row.actor?.loginId ?? '',
      action: row.action,
      entity: row.entity,
      entityId: row.entityId,
      ip: row.ip,
    })),
    total: page.total,
    entities: page.entities,
    actions: page.actions,
    filters: {
      entity: query.entity ?? '',
      action: query.action ?? '',
      from: query.from ?? '',
      to: query.to ?? '',
    },
  };

  return <AuditScreen view={view} />;
}

/** `to` covers the whole day, so a one-day filter is not an empty range. */
function parseDay(value: string | undefined, endOfDay = false): Date | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
