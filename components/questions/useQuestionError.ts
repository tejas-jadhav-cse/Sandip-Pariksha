'use client';

import {useCallback} from 'react';
import {useTranslations} from 'next-intl';
import type {QuestionActionState} from '@/app/f/questions/actions';

/**
 * A refused question-bank action, in the teacher's language
 * (`questions.error.*`). The upload route answers with its own `message`,
 * which is shown as it came when there is no code.
 */
export function useQuestionError(): (state: QuestionActionState) => string {
  const t = useTranslations('questions');
  return useCallback(
    (state: QuestionActionState) =>
      state.error
        ? t(`error.${state.error}`, state.values ?? {})
        : (state.message ?? t('error.failed')),
    [t],
  );
}
