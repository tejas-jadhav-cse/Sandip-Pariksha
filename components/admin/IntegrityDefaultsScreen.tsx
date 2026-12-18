'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {VStack} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {TextInput} from '@astryxdesign/core/TextInput';
import {PageFrame} from '@/components/layout/PageFrame';
import type {LiveRuleDefaults} from '@/lib/settings';

/**
 * Anti-cheating defaults (spec §11, §12.4 `/sa/integrity`): what the
 * "Create live exam" form starts with. The teacher can still change each one
 * for a particular exam. Safe Exam Browser is not offered: it is Phase 2 and
 * nothing enforces it yet.
 *
 * A short settings form (D-137): one column of fields, Save in the header.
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
    <PageFrame
      width="narrow"
      title={t('title')}
      subtitle={t('subtitle')}
      actions={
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
      }
    >
      {status === 'saved' ? (
        <Banner status="success" collapsible={false} title={t('saved')} />
      ) : null}
      {status === 'failed' ? (
        <Banner status="error" collapsible={false} title={t('saveFailed')} />
      ) : null}

      <VStack gap={5}>
        <TextInput
          label={t('warningLimit')}
          description={t('warningLimitHint')}
          inputMode="numeric"
          value={String(values.warningLimit)}
          onChange={(value: string) => set('warningLimit', Number(value))}
          width={160}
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
      </VStack>
    </PageFrame>
  );
}
