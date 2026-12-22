import {type NextRequest, NextResponse} from 'next/server';
import {APP_ORIGIN, SESSION_COOKIE} from '@landing/lib/config';
import {LOCALE_COOKIE, resolveLandingLocale} from '@landing/lib/locale';

/**
 * `/` for the landing page (D-167), decided before any page is touched, so a
 * signed-in user never sees it flash and the page itself stays static.
 *
 * - With the LMS's session cookie: off to the LMS, whose own `/` sends each
 *   role to its home (or a stale session to sign-in). In production Caddy
 *   already sends these requests to the LMS; this is the same rule for when
 *   the landing app is reached directly (development, a misrouted request).
 *   With no APP_ORIGIN the LMS is this same domain, so `/login` — which also
 *   redirects a signed-in user to their home — avoids a loop through `/`.
 * - Otherwise `/` is rewritten to the pre-rendered `/en` or `/mr`. The address
 *   bar keeps `/` (or `/?lang=mr`); `/en` and `/mr` themselves redirect there.
 */
export function middleware(request: NextRequest): NextResponse {
  const {pathname, searchParams} = request.nextUrl;

  if (pathname === '/en' || pathname === '/mr') {
    const target = request.nextUrl.clone();
    target.pathname = '/';
    target.search = pathname === '/mr' ? '?lang=mr' : '';
    return NextResponse.redirect(target, 308);
  }

  if (request.cookies.get(SESSION_COOKIE)?.value) {
    return NextResponse.redirect(
      APP_ORIGIN ? `${APP_ORIGIN}/` : new URL('/login', request.url),
      307,
    );
  }

  const locale = resolveLandingLocale(
    searchParams.get('lang'),
    request.cookies.get(LOCALE_COOKIE)?.value,
  );
  const target = request.nextUrl.clone();
  target.pathname = `/${locale}`;
  target.search = '';
  const response = NextResponse.rewrite(target);
  // The language follows the cookie as well as the address, so caches must
  // keep the two apart.
  response.headers.set('Vary', 'Cookie');
  return response;
}

export const config = {matcher: ['/', '/en', '/mr']};
