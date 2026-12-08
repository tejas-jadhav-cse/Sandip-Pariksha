import {NextResponse} from 'next/server';
import {pingDatabase} from '@/lib/prisma';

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
  const database = await pingDatabase();

  return NextResponse.json(
    {
      ok: true,
      service: 'web',
      uptimeSeconds: Math.round(process.uptime()),
      checks: {database},
      at: new Date().toISOString(),
    },
    {headers: {'cache-control': 'no-store'}},
  );
}
