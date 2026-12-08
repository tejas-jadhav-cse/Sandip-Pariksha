'use client';

import {useActionState, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Eye, EyeOff} from 'lucide-react';
import {Button} from '@astryxdesign/core/Button';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {TextInput} from '@astryxdesign/core/TextInput';
import {signIn} from '@/lib/auth/actions';
import {EMPTY_SIGN_IN_STATE} from '@/lib/auth/policy';
import {FormBanner} from './FormBanner';
import styles from './SignInForm.module.css';

/**
 * Shared sign-in form for students (PRN) and faculty (faculty ID).
 * Matches design/Login.dc.html — the password field carries an icon-only
 * show/hide button on its trailing edge.
 *
 * The action does the deciding; this component only shows what came back. It
 * never learns *why* a sign-in failed beyond the message it is handed, because
 * the server deliberately returns the same refusal for an unknown PRN and a
 * wrong password (lib/auth/actions.ts).
 *
 * Astryx inputs are controlled, so the values are held in state; `htmlName`
 * is what puts them into the FormData the action receives.
 */
export function SignInForm({next}: {next?: string}) {
  const t = useTranslations('login');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [state, formAction, isPending] = useActionState(signIn, EMPTY_SIGN_IN_STATE);

  return (
    <form action={formAction} noValidate>
      <Stack gap={4}>
        {state.error === 'lockedOut' ? (
          <FormBanner
            status="warning"
            title={t('lockedOutTitle')}
            description={t('lockedOut', {minutes: state.minutesLeft ?? 15})}
          />
        ) : null}
        {state.error === 'rateLimited' ? (
          <FormBanner
            status="warning"
            title={t('rateLimitedTitle')}
            description={t('rateLimited')}
          />
        ) : null}
        {state.error === 'blocked' ? (
          <FormBanner title={t('blockedTitle')} description={t('blocked')} />
        ) : null}
        {state.error === 'invalidCredentials' ? (
          <FormBanner title={t('invalidCredentialsTitle')} description={t('invalidCredentials')} />
        ) : null}

        {next ? <input type="hidden" name="next" value={next} /> : null}

        <TextInput
          label={t('loginIdLabel')}
          placeholder={t('loginIdPlaceholder')}
          value={loginId}
          onChange={setLoginId}
          size="lg"
          htmlName="loginId"
          autoComplete="username"
          autoCapitalize="characters"
          hasSpellCheck={false}
          hasAutoCorrect={false}
          width="100%"
        />

        <HStack gap={2} vAlign="end" className={styles.passwordRow}>
          <TextInput
            label={t('passwordLabel')}
            type={isPasswordVisible ? 'text' : 'password'}
            value={password}
            onChange={setPassword}
            size="lg"
            htmlName="password"
            autoComplete="current-password"
            hasSpellCheck={false}
            width="100%"
            containerClassName={styles.passwordField}
          />
          <Button
            variant="secondary"
            size="lg"
            isIconOnly
            icon={isPasswordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
            label={t('togglePassword')}
            onClick={() => setIsPasswordVisible((visible) => !visible)}
          />
        </HStack>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          width="100%"
          label={isPending ? t('submitting') : t('submit')}
          isDisabled={isPending}
        />
      </Stack>
    </form>
  );
}
