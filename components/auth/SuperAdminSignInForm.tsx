'use client';

import {useActionState, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Stack} from '@astryxdesign/core/Stack';
import {TextInput} from '@astryxdesign/core/TextInput';
import {signInSuperAdmin} from '@/lib/auth/actions';
import {EMPTY_SIGN_IN_STATE} from '@/lib/auth/policy';
import {FormBanner} from './FormBanner';
import {OtpInput} from './OtpInput';
import {TotpEnrolmentPanel} from './TotpEnrolmentPanel';

/**
 * Super-admin sign-in: email + password + TOTP (design/AdminLogin.dc.html).
 *
 * The form has two shapes. Normally it is three fields. On the very first
 * sign-in the account has no authenticator yet, so a correct password brings
 * back a QR code to scan and the same form asks for a code from it — the
 * secret is only written to the account once a code proves the app has it,
 * which means an abandoned enrolment leaves the account exactly as it was.
 */
export function SuperAdminSignInForm() {
  const t = useTranslations('superAdminLogin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [state, formAction, isPending] = useActionState(signInSuperAdmin, EMPTY_SIGN_IN_STATE);

  const enrolment = state.enrolment;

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
        {state.error === 'totpRequired' ? (
          <FormBanner title={t('totpRequiredTitle')} description={t('totpRequired')} />
        ) : null}
        {state.error === 'totpInvalid' ? (
          <FormBanner title={t('totpInvalidTitle')} description={t('totpInvalid')} />
        ) : null}
        {state.error === 'invalidCredentials' ? (
          <FormBanner title={t('invalidCredentialsTitle')} description={t('invalidCredentials')} />
        ) : null}

        {enrolment ? (
          <>
            <TotpEnrolmentPanel qrSvg={enrolment.qrSvg} typedKey={enrolment.typedKey} />
            <input type="hidden" name="enrolSecret" value={enrolment.secretKey} />
          </>
        ) : null}

        <TextInput
          label={t('emailLabel')}
          type="email"
          value={email}
          onChange={setEmail}
          size="lg"
          htmlName="email"
          autoComplete="username"
          hasSpellCheck={false}
          width="100%"
        />
        <TextInput
          label={t('passwordLabel')}
          type="password"
          value={password}
          onChange={setPassword}
          size="lg"
          htmlName="password"
          autoComplete="current-password"
          width="100%"
        />

        <OtpInput
          value={code}
          onChange={setCode}
          name="code"
          legend={enrolment ? t('totpEnrolLegend') : t('totpLegend')}
          digitLabel={(position) => t('digitLabel', {position})}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          width="100%"
          label={isPending ? t('submitting') : enrolment ? t('confirmEnrolment') : t('submit')}
          isDisabled={isPending}
        />
      </Stack>
    </form>
  );
}
