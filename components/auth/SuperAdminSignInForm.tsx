'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {OtpInput} from './OtpInput';

/**
 * Super-admin sign-in: email + password + TOTP (design/AdminLogin.dc.html).
 *
 * M0 renders the form. M2 adds the server action — Argon2id verification,
 * otplib code check, the TOTP enrolment QR on first sign-in, and the audit-log
 * entry every attempt writes.
 */
export function SuperAdminSignInForm() {
  const t = useTranslations('superAdminLogin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice('Super-admin sign-in is enabled in milestone M2.');
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap={4}>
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
          legend={t('totpLegend')}
          digitLabel={(position) => t('digitLabel', {position})}
        />

        <Button type="submit" variant="primary" size="lg" width="100%" label={t('submit')} />

        {notice ? (
          <Text type="supporting" color="secondary">
            {notice}
          </Text>
        ) : null}
      </Stack>
    </form>
  );
}
