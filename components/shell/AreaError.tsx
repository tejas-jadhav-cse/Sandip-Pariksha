'use client';

import {useEffect} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {CloudAlert, Eye} from 'lucide-react';
import {isViewAsRefusal} from '@/lib/auth/view-as-refusal';

/**
 * A page that failed to load, shown inside the role area's sidebar frame
 * (each area's `error.tsx`) so the student or teacher keeps their navigation
 * and can simply try again. The root `app/error.tsx` still covers anything
 * that breaks the frame itself.
 *
 * One failure is not a failure: a button pressed while a super admin is
 * viewing as someone, which view-as refuses (spec §12.4). That one says so.
 */
export function AreaError({error, reset}: {error: Error; reset: () => void}) {
  const t = useTranslations('errors');
  const tViewAs = useTranslations('viewAs');

  useEffect(() => {
    // Never render the raw message: it can carry query or key material.
    console.error(error);
  }, [error]);

  if (isViewAsRefusal(error)) {
    return (
      <EmptyState
        icon={<Eye size={32} aria-hidden="true" />}
        title={tViewAs('refusedTitle')}
        description={tViewAs('refusedBody')}
        headingLevel={1}
        actions={<Button variant="primary" onClick={reset} label={tViewAs('backToPage')} />}
      />
    );
  }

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
