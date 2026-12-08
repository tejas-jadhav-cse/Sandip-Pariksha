/**
 * UI locales. Content (syllabus, questions, exam papers) is always English —
 * only the interface is translated (spec §1).
 */
export const LOCALES = ['en', 'mr'] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

/** Cookie the UI language switch writes; read by lib/i18n/request.ts. */
export const LOCALE_COOKIE = 'NEXT_LOCALE';

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  mr: 'मराठी',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}
