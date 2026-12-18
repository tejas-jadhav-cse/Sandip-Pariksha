import {auditExport, userForAction} from '@/lib/http';
import {auditCsv, auditPage} from '@/lib/analytics/audit';

/**
 * The audit log as CSV (spec §12.4).
 *
 * Capped at 5000 rows: a browser download is not a database export, and the
 * full-archive route is `/sa/backups`. The filters the screen was showing
 * come along, so what downloads is what was on screen.
 */

const MAX_ROWS = 5000;

export async function GET(request: Request): Promise<Response> {
  const {user, refusal} = await userForAction('settings.manage');
  if (refusal) return refusal;

  const url = new URL(request.url);
  const page = await auditPage(
    {
      entity: url.searchParams.get('entity') || undefined,
      action: url.searchParams.get('action') || undefined,
      from: parseDay(url.searchParams.get('from')),
      to: parseDay(url.searchParams.get('to'), true),
    },
    MAX_ROWS,
  );

  const name = `audit-${new Date().toISOString().slice(0, 10)}.csv`;

  await auditExport(user, 'audit-log.csv', 'AuditLog', null, {rows: page.rows.length});

  return new Response(auditCsv(page.rows), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
    },
  });
}

function parseDay(value: string | null, endOfDay = false): Date | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
