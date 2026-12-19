'use client';

import {useCallback} from 'react';
import {useTranslations} from 'next-intl';
import type {BatchActionState} from '@/app/f/batches/actions';

/** A failed batch action's message, in the teacher's language (`batches.error.*`). */
export function useBatchError(): (state: BatchActionState) => string {
  const t = useTranslations('batches');
  return useCallback(
    (state: BatchActionState) =>
      state.error ? t(`error.${state.error}`, state.values ?? {}) : t('error.failed'),
    [t],
  );
}
