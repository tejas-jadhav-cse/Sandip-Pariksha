import {NextResponse} from 'next/server';
import {Role} from '@prisma/client';
import {AUDIT, audit} from '@/lib/audit';
import {readSession, requestContext} from '@/lib/auth/session';
import {viewAsClaimsForAudit} from '@/lib/auth/view-as';
import {VIEW_AS_COOKIE} from '@/lib/auth/view-as-token';
import {isProduction} from '@/lib/env';
import {refuseCrossSite} from '@/lib/http';

/**
 * Ends "view as" (spec §12.4: the banner's Exit). The one write a view-as
 * browser is allowed (middleware.ts), and it can only ever take the
 * impersonation away.
 *
 * Posted by a plain form from the red banner, so the browser does a full page
 * load afterwards: nothing rendered as the other person stays in the client
 * router's cache. The cookie goes whether or not the ticket was still good —
 * a dead ticket is exactly the one someone needs to be rid of.
 */

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const refusal = refuseCrossSite(request);
  if (refusal) return refusal;

  const claims = await viewAsClaimsForAudit();
  if (claims) {
    const {ip} = await requestContext();
    await audit({
      actorId: claims.adminId,
      action: AUDIT.viewAsEnd,
      entity: 'User',
      entityId: claims.targetId,
      after: {reason: 'exit'},
      ip,
    });
  }

  // Back to the start screen for a super admin; anyone else to the root,
  // which sends them wherever their own session belongs.
  const session = await readSession();
  const next = session?.user.role === Role.SUPER_ADMIN ? '/sa/view-as' : '/';

  // A relative Location: behind Caddy the request's own URL names the
  // internal host, not the one the browser used.
  const response = new NextResponse(null, {
    status: 303,
    headers: {location: next, 'cache-control': 'no-store'},
  });
  response.cookies.set(VIEW_AS_COOKIE, '', {
    path: '/',
    expires: new Date(0),
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction(),
  });
  return response;
}
