'use client';

import {useEffect} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {CloudAlert} from 'lucide-react';

/**
 * A page that failed to load, shown inside the role area's sidebar frame
 * (each area's `error.tsx`) so the student or teacher keeps their navigation
 * and can simply try again. The root `app/error.tsx` still covers anything
 * that breaks the frame itself.
 */
export function AreaError({error, reset}: {error: Error; reset: () => void}) {
  const t = useTranslations('errors');

  useEffect(() => {
    // Never render the raw message: it can carry query or key material.
    console.error(error);
  }, [error]);

  return (
    <EmptyState
      icon={<CloudAlert size={32} aria-hidden="true" />}
      title={t('genericTitle')}
      description={t('genericBody')}
      headingLevel={1}
      actions={<Button variant="primary" onClick={reset} label={t('retry')} />}
    />
  );
}
