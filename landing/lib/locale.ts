import {DEFAULT_LOCALE, LOCALE_COOKIE, LOCALES, isLocale, type Locale} from '@/lib/i18n/locales';

/**
 * The landing page's two languages (D-167): the same locales, labels and
 * cookie as the LMS (lib/i18n/locales.ts), so a choice made here carries on
 * to the sign-in page, and one made there shows here.
 *
 * The page is pre-rendered once per language (`/en`, `/mr`) and the
 * middleware rewrites `/` to one of them. What a visitor sees in the address
 * bar is `/` or `/?lang=mr`. No message imports here: the middleware uses it.
 */
export {DEFAULT_LOCALE, LOCALE_COOKIE, LOCALES, isLocale, type Locale};
export {LOCALE_LABELS} from '@/lib/i18n/locales';

/** `?lang=` first (a shared link), then the cookie, then English. */
export function resolveLandingLocale(query: string | null, cookie: string | undefined): Locale {
  if (isLocale(query)) return query;
  if (isLocale(cookie)) return cookie;
  return DEFAULT_LOCALE;
}

/** The public address of each language. */
export function localePath(locale: Locale): string {
  return locale === DEFAULT_LOCALE ? '/' : `/?lang=${locale}`;
}

/** `{name}` placeholders, nothing more: the landing strings need no ICU. */
export function format(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}
