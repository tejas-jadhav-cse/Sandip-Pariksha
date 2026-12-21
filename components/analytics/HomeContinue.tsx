'use client';

import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {useIsPhone} from '@/components/useIsPhone';

/**
 * "Continue where you left off" on Home: the one timed paper the student
 * opened and has not handed in (lib/attempts/open.ts). Pressing Start on
 * Tests resumes it anyway; this puts the way back on the first screen they
 * see, with the time it has left. A phone gets the desktop note instead of
 * a button that would only lead to "open this on a desktop".
 */
export function HomeContinue({
  attemptId,
  title,
  status,
}: {
  attemptId: string;
  title: string;
  status: string;
}) {
  const t = useTranslations('tests');
  const isPhone = useIsPhone();
  return (
    <Banner
      status="info"
      // Rounded like every other card on Home (owner, 21 Dec 2026, D-166);
      // "section" is Astryx's square, edge-to-edge page banner.
      container="card"
      collapsible={false}
      title={`${t('continueTitle')}: ${title}`}
      description={isPhone ? `${status} · ${t('opensOnDesktop')}` : status}
      endContent={
        isPhone ? undefined : (
          <Button href={`/s/exam/${attemptId}`} variant="primary" size="sm" label={t('continue')} />
        )
      }
    />
  );
}
