'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Eye, EyeOff} from 'lucide-react';
import {Button} from '@astryxdesign/core/Button';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import styles from './SignInForm.module.css';

/**
 * Shared sign-in form for students (PRN) and faculty (faculty ID).
 * Matches design/Login.dc.html — the password field carries an icon-only
 * show/hide button on its trailing edge.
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
