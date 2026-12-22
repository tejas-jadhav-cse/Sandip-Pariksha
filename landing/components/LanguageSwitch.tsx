'use client';

import {useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {LOCALE_COOKIE, LOCALES, isLocale, localePath, type Locale} from '@landing/lib/locale';

const SHORT_LABELS: Record<Locale, string> = {en: 'EN', mr: 'मराठी'};

/**
 * EN | मराठी (D-167). Writes the LMS's own language cookie, so the sign-in
 * page opens in the same language, then moves to `/` or `/?lang=mr` without
 * a reload; `<html lang>` follows.
 */
export function LanguageSwitch({locale, label}: {locale: Locale; label: string}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleChange(next: string) {
    if (!isLocale(next) || next === locale) return;
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = next;
    const target = localePath(next);
    // Already at that address (`/`, reached in Marathi by the cookie): the
    // address stays and the page is fetched again with the new cookie.
    const here = window.location.pathname + window.location.search;
    startTransition(() =>
      here === target ? router.refresh() : router.replace(target, {scroll: false}),
    );
  }

  return (
    <SegmentedControl
      label={label}
      value={locale}
      onChange={handleChange}
      size="sm"
      isDisabled={isPending}
    >
      {LOCALES.map((code) => (
        <SegmentedControlItem key={code} value={code} label={SHORT_LABELS[code]} />
      ))}
    </SegmentedControl>
  );
}
