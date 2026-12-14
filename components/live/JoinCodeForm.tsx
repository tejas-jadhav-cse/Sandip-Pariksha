'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {isTypedCodeComplete, normaliseExamCode} from '@/lib/live/code-format';

/** The signed-out code box: goes to /join/<code>, where sign-in happens. */
export function JoinCodeForm() {
  const t = useTranslations('join');
  const router = useRouter();
  const [code, setCode] = useState('');
  const ready = isTypedCodeComplete(code);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) router.push(`/join/${normaliseExamCode(code)}`);
      }}
    >
      <Stack gap={4}>
        <TextInput
          label={t('codeLabel')}
          placeholder={t('placeholder')}
          value={code}
          onChange={setCode}
          autoComplete="off"
          hasSpellCheck={false}
          size="lg"
        />
        <Text color="secondary">{t('hint')}</Text>
        <Button type="submit" variant="primary" label={t('continue')} isDisabled={!ready} />
      </Stack>
    </form>
  );
}
