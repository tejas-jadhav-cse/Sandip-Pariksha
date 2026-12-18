'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {recordLoadTestAction} from '@/app/f/readiness/actions';

/**
 * The super admin's record of the load test (Phase 2 §G6): passed or not,
 * the day, and the numbers worth keeping. The run itself happens on the
 * server and another PC (docs/runbook/load-test.md); this is the tick.
 */
export function LoadTestForm({
  current,
}: {
  current: {passed: boolean; at: string; note: string; by: string} | null;
}) {
  const t = useTranslations('readiness.loadTest');
  const router = useRouter();
  const [passed, setPassed] = useState('passed');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<{ok: boolean; text: string} | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Card padding={5}>
      <VStack gap={4}>
        <Text color="secondary">
          {current
            ? t(current.passed ? 'currentPassed' : 'currentFailed', {
                at: current.at,
                by: current.by,
                note: current.note || '—',
              })
            : t('currentNone')}
        </Text>

        {message ? (
          <Banner status={message.ok ? 'success' : 'error'} collapsible={false} title={message.text} />
        ) : null}

        <SegmentedControl label={t('result')} value={passed} onChange={setPassed}>
          <SegmentedControlItem value="passed" label={t('passed')} />
          <SegmentedControlItem value="failed" label={t('failed')} />
        </SegmentedControl>
        <TextInput label={t('date')} description={t('dateHint')} value={date} onChange={setDate} />
        <TextArea
          label={t('note')}
          description={t('noteHint')}
          value={note}
          onChange={(value) => setNote(value)}
          rows={3}
          maxLength={500}
        />
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Button
            variant="primary"
            label={t('record')}
            isDisabled={pending || !/^\d{4}-\d{2}-\d{2}$/.test(date)}
            onClick={() =>
              startTransition(async () => {
                const outcome = await recordLoadTestAction({passed: passed === 'passed', date, note});
                setMessage({ok: outcome.ok, text: outcome.ok ? t('saved') : t('invalid')});
                if (outcome.ok) router.refresh();
              })
            }
          />
          <Text type="supporting" color="secondary">
            {t('howTo')}
          </Text>
        </HStack>
      </VStack>
    </Card>
  );
}
