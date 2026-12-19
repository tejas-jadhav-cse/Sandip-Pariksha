'use client';

import {useCallback, useEffect, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {useToast} from '@astryxdesign/core/Toast';
import type {ActionState} from '@/app/f/students/actions';

type StudentAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;

const EMPTY: ActionState = {ok: true};

/** A failed action's message, in the teacher's language (`students.error.*`). */
export function useStudentError(): (state: ActionState) => string {
  const t = useTranslations('students');
  return useCallback(
    (state: ActionState) =>
      state.error ? t(`error.${state.error}`, state.values ?? {}) : t('error.failed'),
    [t],
  );
}

/**
 * Runs one of the students actions over some students and says how it went:
 * a toast either way (the toolbar a teacher pressed is where they are looking,
 * not a panel at the side), then a refresh so the roll shows the change.
 *
 * `success` turns the result into the toast's words; the result itself is
 * handed back for anything more (a slip token to keep).
 */
export function useStudentAction() {
  const router = useRouter();
  const showToast = useToast();
  const errorText = useStudentError();
  const [isPending, startTransition] = useTransition();

  const run = useCallback(
    (
      action: StudentAction,
      userIds: readonly string[],
      extra: Record<string, string>,
      success: (result: ActionState) => string,
      after?: (result: ActionState) => void,
    ) => {
      const formData = new FormData();
      for (const id of userIds) formData.append('userId', id);
      for (const [key, value] of Object.entries(extra)) formData.append(key, value);

      startTransition(async () => {
        let result: ActionState;
        try {
          result = await action(EMPTY, formData);
        } catch {
          result = {ok: false, error: 'failed'};
        }
        showToast(result.ok ? {body: success(result)} : {body: errorText(result), type: 'error'});
        after?.(result);
        router.refresh();
      });
    },
    [router, showToast, errorText],
  );

  return {run, isPending};
}

/**
 * Asks before the page is closed while freshly issued passwords have not been
 * downloaded: the slip link is the only place they exist, and it is gone
 * with the page (spec §13.6, D-29).
 */
export function useLeaveWarning(isActive: boolean): void {
  useEffect(() => {
    if (!isActive) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers show the dialog only when this is set.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isActive]);
}
