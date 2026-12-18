'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Divider} from '@astryxdesign/core/Divider';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {Switch} from '@astryxdesign/core/Switch';
import {FormSection} from '@/components/layout/FormSection';
import {PageFrame} from '@/components/layout/PageFrame';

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
    <PageFrame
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

      <FormSection title={t('mcqHeading')} description={t('appliesFromNow')}>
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
      </FormSection>

      <Divider />

      <FormSection title={t('q7Heading')}>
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
      </FormSection>

      <Divider />

      <FormSection title={t('q1Heading')}>
        <Switch
          label={t('trailingDot')}
          description={t('trailingDotHint')}
          value={values.ignoreTrailingPunctuation}
          onChange={(value: boolean) => set('ignoreTrailingPunctuation', value)}
        />
      </FormSection>
    </PageFrame>
  );
}
