'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Stack, HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';

/**
 * Shared sign-in form for students (PRN) and faculty (faculty ID), spec §12.1.
 *
 * M0 renders the form only. M2 replaces `handleSubmit` with the `signIn`
 * server action (Argon2id verification, 5-failures/15-minute lockout,
 * role-based redirect).
 */
export function SignInForm() {
  const t = useTranslations('login');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice('Accounts are enabled in milestone M2. Nothing is submitted yet.');
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap={4}>
        <TextInput
          label={t('loginIdLabel')}
          placeholder={t('loginIdPlaceholder')}
          value={loginId}
          onChange={setLoginId}
          htmlName="loginId"
          autoComplete="username"
          autoCapitalize="characters"
          hasSpellCheck={false}
          hasAutoCorrect={false}
          isRequired
          width="100%"
        />

        <Stack gap={1}>
          <TextInput
            label={t('passwordLabel')}
            type={isPasswordVisible ? 'text' : 'password'}
            value={password}
            onChange={setPassword}
            htmlName="password"
            autoComplete="current-password"
            hasSpellCheck={false}
            isRequired
            width="100%"
          />
          <HStack justify="end">
            <Button
              variant="ghost"
              size="sm"
              label={isPasswordVisible ? t('hidePassword') : t('showPassword')}
              onClick={() => setIsPasswordVisible((visible) => !visible)}
            />
          </HStack>
        </Stack>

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
