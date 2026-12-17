'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {Text} from '@astryxdesign/core/Text';
import styles from '@/components/analytics/Analytics.module.css';

/**
 * Answer-checking rules (spec §9.2, §12.4 `/sa/rules`).
 *
 * Spec §20 still lists the Q4/Q5 partial-marking rule and the Q7
 * ">5 attempted" rule as open with the board. Whatever the answer, it is a
 * switch here — not a release. A change applies to papers submitted after
 * it; nothing already marked is re-scored.
 */
export interface RulesView {
  mcqWrongOptionZeroes: boolean;
  mcqPartialCredit: boolean;
  q7Counted: 'FIRST_ATTEMPTED' | 'BEST';
  ignoreTrailingPunctuation: boolean;
}

export function RulesScreen({
  view,
  save,
}: {
  view: RulesView;
  save: (values: RulesView) => Promise<{ok: boolean}>;
}) {
  const t = useTranslations('adminRules');
  const router = useRouter();
  const [values, setValues] = useState(view);
  const [status, setStatus] = useState<'idle' | 'saved' | 'failed'>('idle');
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof RulesView>(key: K, value: RulesView[K]) => {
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
          <Heading level={2}>{t('mcqHeading')}</Heading>
          <Switch
            label={t('wrongZeroes')}
            description={t('wrongZeroesHint')}
            value={values.mcqWrongOptionZeroes}
            onChange={(value: boolean) => set('mcqWrongOptionZeroes', value)}
          />
          <Switch
            label={t('partialCredit')}
            description={t('partialCreditHint')}
            value={values.mcqPartialCredit}
            onChange={(value: boolean) => set('mcqPartialCredit', value)}
          />
        </Stack>
      </Card>

      <Card padding={5}>
        <Stack gap={4}>
          <Heading level={2}>{t('q7Heading')}</Heading>
          <RadioList
            label={t('q7Label')}
            value={values.q7Counted}
            onChange={(value: string) =>
              set('q7Counted', value === 'BEST' ? 'BEST' : 'FIRST_ATTEMPTED')
            }
          >
            <RadioListItem value="FIRST_ATTEMPTED" label={t('q7First')} />
            <RadioListItem value="BEST" label={t('q7Best')} />
          </RadioList>
        </Stack>
      </Card>

      <Card padding={5}>
        <Stack gap={4}>
          <Heading level={2}>{t('q1Heading')}</Heading>
          <Switch
            label={t('trailingDot')}
            description={t('trailingDotHint')}
            value={values.ignoreTrailingPunctuation}
            onChange={(value: boolean) => set('ignoreTrailingPunctuation', value)}
          />
        </Stack>
      </Card>

      <Text type="supporting" color="secondary">
        {t('appliesFromNow')}
      </Text>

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
