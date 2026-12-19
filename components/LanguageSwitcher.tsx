'use client';

import {useTransition} from 'react';
import {useLocale, useTranslations} from 'next-intl';
import {useRouter} from 'next/navigation';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {setLanguage} from '@/lib/auth/actions';
import {LOCALE_COOKIE, LOCALE_LABELS, LOCALES, isLocale} from '@/lib/i18n/locales';

/**
 * English ↔ Marathi switch (spec §12.1).
 *
 * The cookie is written immediately so the next render is already in the new
 * language even when signed out. For a signed-in user the server action also
 * stores it on the account, so the choice follows them to any lab PC — and if
 * that call fails, the cookie has still done its job for this browser.
 */
export function LanguageSwitcher({size = 'sm'}: {size?: 'sm' | 'md' | 'lg'}) {
  const locale = useLocale();
  const t = useTranslations('common');
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleChange(next: string) {
    if (!isLocale(next) || next === locale) return;
    // One year, site-wide, read by lib/i18n/request.ts on the server.
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;

    startTransition(async () => {
      // Saving to the account is a bonus; the cookie already switched this
      // browser, so a failed save must not stop the page from re-rendering.
      try {
        await setLanguage(next);
      } catch {
        // Signed out, or the server is busy: the cookie still holds.
      }
      router.refresh();
    });
  }

  return (
    <SegmentedControl
      label={t('language')}
      value={locale}
      onChange={handleChange}
      size={size}
      isDisabled={isPending}
    >
      {LOCALES.map((code) => (
        <SegmentedControlItem key={code} value={code} label={LOCALE_LABELS[code]} />
      ))}
    </SegmentedControl>
  );
}
