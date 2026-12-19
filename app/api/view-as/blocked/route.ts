import {getTranslations} from 'next-intl/server';
import {headers} from 'next/headers';
import {AUDIT, audit} from '@/lib/audit';
import {requestContext} from '@/lib/auth/session';
import {viewAsClaimsForAudit} from '@/lib/auth/view-as';
import {VIEW_AS_REFUSAL_MARKER} from '@/lib/auth/view-as-refusal';
import {VIEW_AS_BLOCKED_HEADER} from '@/lib/auth/view-as-token';

/**
 * Where the middleware sends a request it refused while a super admin is
 * viewing as someone (middleware.ts): a write of any kind, or one of the few
 * reads that stay closed even read-only. Nothing the original request asked
 * for runs; this records the attempt and answers 403.
 *
 * The answer takes the shape its caller can use:
 *   - a server action gets `text/plain`, which the browser turns into the
 *     action's error message (the area error page recognises it);
 *   - a `fetch` to one of our route handlers gets the `{ok, message}` JSON
 *     they all answer with;
 *   - a refused read gets a sentence.
 */

export const dynamic = 'force-dynamic';

type Refused = {kind: 'action' | 'write' | 'read'; method: string; path: string};

function refusedRequest(raw: string | null): Refused | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<Refused>;
    if (
      (parsed.kind === 'action' || parsed.kind === 'write' || parsed.kind === 'read') &&
      typeof parsed.method === 'string' &&
      typeof parsed.path === 'string'
    ) {
      return {
        kind: parsed.kind,
        method: parsed.method.slice(0, 10),
        path: parsed.path.slice(0, 300),
      };
    }
  } catch {
    // Not ours.
  }
  return null;
}

async function refuse(): Promise<Response> {
  const refused = refusedRequest((await headers()).get(VIEW_AS_BLOCKED_HEADER));
  const t = await getTranslations('viewAs');

  // Only a request the middleware actually refused is recorded — its header
  // is set by the middleware alone, which strips any the browser sent.
  if (refused) {
    const claims = await viewAsClaimsForAudit();
    if (claims) {
      const {ip} = await requestContext();
      await audit({
        actorId: claims.adminId,
        action: AUDIT.viewAsBlockedWrite,
        entity: 'User',
        entityId: claims.targetId,
        after: {method: refused.method, path: refused.path, kind: refused.kind},
        ip,
      });
    }
  }

  const noStore = {'cache-control': 'no-store'};

  if (refused?.kind === 'write') {
    return Response.json(
      {ok: false, code: VIEW_AS_REFUSAL_MARKER, message: t('refusedWrite')},
      {status: 403, headers: noStore},
    );
  }

  const message = refused?.kind === 'read' ? t('refusedRead') : t('refusedWrite');
  // Exactly `text/plain`: that is what the browser's server-action client
  // checks for before it uses the body as the error message.
  return new Response(`${VIEW_AS_REFUSAL_MARKER}: ${message}`, {
    status: 403,
    headers: {'content-type': 'text/plain', ...noStore},
  });
}

export const GET = refuse;
export const HEAD = refuse;
export const POST = refuse;
export const PUT = refuse;
export const PATCH = refuse;
export const DELETE = refuse;
