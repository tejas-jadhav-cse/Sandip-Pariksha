'use client';

import {useTransition} from 'react';
import {useLocale} from 'next-intl';
import {useRouter} from 'next/navigation';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {LOCALE_COOKIE, LOCALE_LABELS, LOCALES, isLocale} from '@/lib/i18n/locales';

/**
 * English ↔ Marathi switch (spec §12.1).
 *
 * M0 writes the NEXT_LOCALE cookie only. From M2 the signed-in user's choice
 * is also persisted to `User.uiLanguage` by a server action.
 */
export function LanguageSwitcher({size = 'sm'}: {size?: 'sm' | 'md' | 'lg'}) {
  const locale = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleChange(next: string) {
    if (!isLocale(next) || next === locale) return;
    // One year, site-wide, readable by lib/i18n/request.ts on the server.
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => router.refresh());
  }

  return (
    <SegmentedControl
      label="Language"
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
