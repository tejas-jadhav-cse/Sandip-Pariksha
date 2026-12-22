/**
 * Where the LMS is, seen from the landing page (D-167).
 *
 * In production both are behind one domain, so every link is relative and
 * NEXT_PUBLIC_APP_ORIGIN stays empty. In development the landing page runs on
 * its own port (3110) and points at the LMS dev server (landing/.env.development).
 */
export const APP_ORIGIN = (process.env.NEXT_PUBLIC_APP_ORIGIN ?? '').replace(/\/+$/, '');

/** A path in the LMS: `/login`, `/join/abc-defg-hij`, `/privacy`. */
export function appHref(path: string): string {
  return `${APP_ORIGIN}${path}`;
}

/**
 * The page's own public address, for the canonical link, hreflang, the
 * sitemap and the share image. The LMS's APP_URL when nothing else is set:
 * the landing page lives at that domain's root.
 */
export function siteUrl(): string {
  const raw =
    process.env.LANDING_SITE_URL || process.env.APP_URL || APP_ORIGIN || 'http://localhost:3110';
  return raw.replace(/\/+$/, '');
}

/** The LMS's session cookie (lib/auth/cookie-names.ts): present = signed in. */
export {SESSION_COOKIE} from '@/lib/auth/cookie-names';
