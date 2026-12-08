import {NextResponse} from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Liveness probe used by docker-compose healthchecks and the e2e smoke test.
 *
 * M0 reports process liveness only. Dependency checks (Postgres via Prisma,
 * Redis, object storage) are added in M1/M2 once those clients have schemas to talk to;
 * `/sa/health` (M10) is the operator-facing view.
 */
export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      service: 'web',
      uptimeSeconds: Math.round(process.uptime()),
      at: new Date().toISOString(),
    },
    {headers: {'cache-control': 'no-store'}},
  );
}
