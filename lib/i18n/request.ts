import {cookies} from 'next/headers';
import {getRequestConfig} from 'next-intl/server';
import {DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale} from './locales';

/**
 * Locale resolution, highest priority first:
 *   1. NEXT_LOCALE cookie (written by the language switch, mirrors User.uiLanguage)
 *   2. DEFAULT_LOCALE ('en')
 *
 * There is no /[locale] route segment: routes are /s, /f, /sa and the exam
 * screen, so the locale lives in the cookie instead of the URL.
 */
export async function resolveLocale(): Promise<Locale> {
  const store = await cookies();
  const fromCookie = store.get(LOCALE_COOKIE)?.value;
  return isLocale(fromCookie) ? fromCookie : DEFAULT_LOCALE;
}

export default getRequestConfig(async () => {
  const locale = await resolveLocale();

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
    timeZone: 'Asia/Kolkata',
    now: new Date(),
  };
});
