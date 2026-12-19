import {type NextRequest, NextResponse} from 'next/server';
import {type ViewAsTokenState, viewAsDecision} from '@/lib/auth/view-as-policy';
import {
  SESSION_COOKIE,
  VIEW_AS_BLOCKED_HEADER,
  VIEW_AS_BLOCKED_PATH,
  VIEW_AS_COOKIE,
  VIEW_AS_HEADERS,
  VIEW_AS_PATH_HEADER,
  VIEW_AS_STAMP_HEADER,
  sessionIdFor,
  verifyViewAsToken,
  viewAsStamp,
  withoutCookie,
} from '@/lib/auth/view-as-token';

/**
 * The read-only guarantee of "view as" (spec §6, §12.4), enforced in one
 * place for every request the app answers.
 *
 * Without a view-as cookie this does nothing at all — the exam screen's
 * autosaves pay one cookie lookup. With one, a request is either:
 *   - a read (GET/HEAD): let through with a stamp, the only thing that makes
 *     the server show the other person (lib/auth/view-as.ts);
 *   - the exit: let through, unstamped;
 *   - anything else: refused, by rewriting it to a route that records the
 *     attempt and answers 403. Server actions are POSTs, so every one of them
 *     is refused here without having to be listed.
 *
 * Fail closed: if the ticket cannot even be checked, writes are refused.
 *
 * The live-exam socket server does not come through here; it refuses a view-
 * as browser itself (realtime/server.ts).
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const token = request.cookies.get(VIEW_AS_COOKIE)?.value;
  if (!token) return NextResponse.next();

  const {pathname} = request.nextUrl;
  const method = request.method;

  let state: ViewAsTokenState;
  try {
    state = await ticketState(token, request.cookies.get(SESSION_COOKIE)?.value);
  } catch {
    state = 'active';
  }

  const headers = new Headers(request.headers);
  for (const name of VIEW_AS_HEADERS) headers.delete(name);

  switch (viewAsDecision({method, pathname, state})) {
    case 'none':
      return NextResponse.next();

    case 'clear': {
      headers.set('cookie', withoutCookie(request.headers.get('cookie'), VIEW_AS_COOKIE));
      const response = NextResponse.next({request: {headers}});
      response.cookies.set(VIEW_AS_COOKIE, '', {
        path: '/',
        expires: new Date(0),
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      });
      return response;
    }

    case 'exit':
      return NextResponse.next({request: {headers}});

    case 'read': {
      const secret = process.env.SESSION_SECRET;
      // No secret, no stamp: the server then shows the super admin as
      // themselves, which is the safe way to be wrong.
      if (secret) headers.set(VIEW_AS_STAMP_HEADER, await viewAsStamp(secret, token));
      headers.set(VIEW_AS_PATH_HEADER, pathname.slice(0, 300));
      return NextResponse.next({request: {headers}});
    }

    case 'block':
    case 'deny': {
      const isAction = request.headers.has('next-action');
      headers.delete('next-action');
      headers.delete('next-router-state-tree');
      headers.set(
        VIEW_AS_BLOCKED_HEADER,
        JSON.stringify({
          kind: isAction ? 'action' : method === 'GET' || method === 'HEAD' ? 'read' : 'write',
          method,
          path: pathname.slice(0, 300),
        }),
      );
      const target = request.nextUrl.clone();
      target.pathname = VIEW_AS_BLOCKED_PATH;
      target.search = '';
      return NextResponse.rewrite(target, {request: {headers}});
    }
  }
}

/**
 * Active, stale or — when nothing can be checked — treated as active, so the
 * request is refused rather than let through.
 */
async function ticketState(
  token: string,
  sessionToken: string | undefined,
): Promise<ViewAsTokenState> {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return 'active';

  const check = await verifyViewAsToken(secret, token);
  if (!check.ok) return 'stale';
  if (!sessionToken) return 'stale';

  let raw = sessionToken;
  try {
    raw = decodeURIComponent(sessionToken);
  } catch {
    return 'stale';
  }
  return (await sessionIdFor(raw)) === check.claims.sessionId ? 'active' : 'stale';
}

export const config = {
  // Everything but the build's static files, which run no app code. API
  // routes, pages and server actions all pass through.
  matcher: ['/((?!_next/static|_next/image).*)'],
};
