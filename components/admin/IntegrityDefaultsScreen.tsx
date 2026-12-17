'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import styles from '@/components/analytics/Analytics.module.css';
import type {LiveRuleDefaults} from '@/lib/settings';

/**
 * Anti-cheating defaults (spec §11, §12.4 `/sa/integrity`): what the
 * "Create live exam" form starts with. The teacher can still change each one
 * for a particular exam. Safe Exam Browser is not offered: it is Phase 2 and
 * nothing enforces it yet.
 */
export function IntegrityDefaultsScreen({
  view,
  save,
}: {
  view: LiveRuleDefaults;
  save: (values: LiveRuleDefaults) => Promise<{ok: boolean}>;
}) {
  const t = useTranslations('adminIntegrity');
  const router = useRouter();
  const [values, setValues] = useState(view);
  const [status, setStatus] = useState<'idle' | 'saved' | 'failed'>('idle');
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof LiveRuleDefaults>(key: K, value: LiveRuleDefaults[K]) => {
    setValues((all) => ({...all, [key]: value}));
    setStatus('idle');
  };

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={0}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('subtitle')}</Text>
      </Stack>

      {status === 'saved' ? (
        <Banner status="success" collapsible={false} title={t('saved')} />
      ) : null}
      {status === 'failed' ? (
        <Banner status="error" collapsible={false} title={t('saveFailed')} />
      ) : null}

      <Card padding={5}>
        <Stack gap={4}>
          <TextInput
            label={t('warningLimit')}
            description={t('warningLimitHint')}
            inputMode="numeric"
            value={String(values.warningLimit)}
            onChange={(value: string) => set('warningLimit', Number(value))}
          />
          <Switch
            label={t('autoSubmit')}
            description={t('autoSubmitHint')}
            value={values.autoSubmitOnLimit}
            onChange={(value: boolean) => set('autoSubmitOnLimit', value)}
          />
          <Switch
            label={t('shuffle')}
            value={values.shuffle}
            onChange={(value: boolean) => set('shuffle', value)}
          />
          <Switch
            label={t('releaseAnswers')}
            value={values.releaseAnswers}
            onChange={(value: boolean) => set('releaseAnswers', value)}
          />
          <Switch
            label={t('releaseQ7Q8')}
            value={values.releaseQ7Q8}
            onChange={(value: boolean) => set('releaseQ7Q8', value)}
          />
        </Stack>
      </Card>

      <HStack gap={2}>
        <Button
          variant="primary"
          label={t('save')}
          isDisabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await save(values);
              setStatus(result.ok ? 'saved' : 'failed');
              if (result.ok) router.refresh();
            })
          }
        />
      </HStack>
    </Stack>
  );
}
