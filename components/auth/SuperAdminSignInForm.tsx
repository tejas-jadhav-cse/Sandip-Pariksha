'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';

/**
 * Super-admin sign-in: email + password + TOTP (spec §1, §12.1).
 *
 * M0 renders the form. M2 adds the server action (Argon2id + otplib
 * verification, TOTP enrolment QR on first sign-in, audit-log entry).
 * The six separate digit boxes from the design land with that work; one
 * six-digit field is the M0 stand-in.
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
          htmlName="email"
          autoComplete="username"
          hasSpellCheck={false}
          isRequired
          width="100%"
        />
        <TextInput
          label={t('passwordLabel')}
          type="password"
          value={password}
          onChange={setPassword}
          htmlName="password"
          autoComplete="current-password"
          isRequired
          width="100%"
        />
        <TextInput
          label={t('totpLabel')}
          description={t('totpDescription')}
          value={code}
          onChange={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
          htmlName="totp"
          autoComplete="one-time-code"
          inputMode="numeric"
          hasSpellCheck={false}
          isRequired
          width="100%"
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
