'use client';

import {useActionState, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Stack} from '@astryxdesign/core/Stack';
import {TextInput} from '@astryxdesign/core/TextInput';
import {changePassword} from '@/lib/auth/actions';
import {EMPTY_CHANGE_PASSWORD_STATE, MIN_PASSWORD_LENGTH} from '@/lib/auth/policy';
import {FormBanner} from './FormBanner';

/**
 * Forced when `User.mustChangePassword` is set, and reachable any time from
 * the account menu (spec §12.1).
 *
 * The card styling comes from the page; this is only the fields, so it reads
 * the same as the sign-in card beside it.
 */
export function ChangePasswordForm() {
  const t = useTranslations('changePassword');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [isVisible, setIsVisible] = useState(false);
  const fieldType = isVisible ? 'text' : 'password';
  const [state, formAction, isPending] = useActionState(
    changePassword,
    EMPTY_CHANGE_PASSWORD_STATE,
  );

  const error = state.error;
  const mismatch = confirm.length > 0 && next !== confirm;

  return (
    <form action={formAction} noValidate>
      <Stack gap={4}>
        {error === 'wrongCurrent' ? (
          <FormBanner title={t('wrongCurrentTitle')} description={t('wrongCurrent')} />
        ) : null}
        {error === 'tooShort' ? (
          <FormBanner
            title={t('tooShortTitle')}
            description={t('tooShort', {min: state.minLength ?? MIN_PASSWORD_LENGTH})}
          />
        ) : null}
        {error === 'mismatch' ? (
          <FormBanner title={t('mismatchTitle')} description={t('mismatch')} />
        ) : null}
        {error === 'sameAsOld' ? (
          <FormBanner title={t('sameAsOldTitle')} description={t('sameAsOld')} />
        ) : null}
        {error === 'notSignedIn' ? (
          <FormBanner title={t('notSignedInTitle')} description={t('notSignedIn')} />
        ) : null}

        <TextInput
          label={t('currentLabel')}
          type={fieldType}
          value={current}
          onChange={setCurrent}
          size="lg"
          htmlName="currentPassword"
          autoComplete="current-password"
          width="100%"
        />
        <TextInput
          label={t('newLabel')}
          description={t('rule', {min: MIN_PASSWORD_LENGTH})}
          type={fieldType}
          value={next}
          onChange={setNext}
          size="lg"
          htmlName="newPassword"
          autoComplete="new-password"
          width="100%"
        />
        <TextInput
          label={t('confirmLabel')}
          type={fieldType}
          value={confirm}
          onChange={setConfirm}
          size="lg"
          htmlName="confirmPassword"
          autoComplete="new-password"
          width="100%"
          status={mismatch ? {type: 'error', message: t('mismatch')} : undefined}
        />

        <CheckboxInput label={t('showPasswords')} value={isVisible} onChange={setIsVisible} />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          width="100%"
          label={isPending ? t('submitting') : t('submit')}
          isLoading={isPending}
        />
      </Stack>
    </form>
  );
}
