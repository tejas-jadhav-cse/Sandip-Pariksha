'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {CalendarClock} from 'lucide-react';
import {joinLiveAction} from '@/app/s/(app)/live/actions';
import {isTypedCodeComplete} from '@/lib/live/code-format';
import styles from './Live.module.css';

/**
 * "Join a live exam" (v2 §5), laid out like a meeting's start screen: the
 * code box on the left, today's exams for the class on the right (stacked on
 * a phone). Join stays disabled until the code is a whole code.
 */

export interface TodayRow {
  code: string;
  title: string;
  time: string;
  status: string;
  state: 'upcoming' | 'lobby' | 'live' | 'ended';
  canJoin: boolean;
}

const STATE_VARIANT = {
  upcoming: 'warning',
  lobby: 'success',
  live: 'error',
  ended: 'neutral',
} as const;

export function JoinLiveScreen({
  initialCode,
  initialError,
  today,
}: {
  initialCode: string;
  initialError: 'nomatch' | 'started' | 'limited' | null;
  today: TodayRow[];
}) {
  const t = useTranslations('join');
  const router = useRouter();
  const [code, setCode] = useState(initialCode);
  const [error, setError] = useState(initialError);
  const [pending, startTransition] = useTransition();

  const join = (typed: string) => {
    setError(null);
    startTransition(async () => {
      const outcome = await joinLiveAction(typed);
      if (outcome.ok) router.push(outcome.href);
      else setError(outcome.reason);
    });
  };

  return (
    <div className={styles.joinPage}>
      <Stack gap={4}>
        <Stack gap={1}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('hint')}</Text>
        </Stack>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (isTypedCodeComplete(code)) join(code);
          }}
        >
          <HStack gap={2} vAlign="end" wrap="wrap">
            <div className={styles.codeInput}>
              <TextInput
                label={t('codeLabel')}
                isLabelHidden
                placeholder={t('placeholder')}
                value={code}
                onChange={(value: string) => {
                  setCode(value);
                  setError(null);
                }}
                size="lg"
                autoComplete="off"
                hasSpellCheck={false}
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              label={t('join')}
              isDisabled={!isTypedCodeComplete(code) || pending}
            />
          </HStack>
        </form>
        {error ? <Banner status="error" title={t(`error.${error}`)} collapsible={false} /> : null}
      </Stack>

      <Card padding={5} className={styles.joinAside}>
        <Stack gap={3}>
          <Heading level={2}>{t('today')}</Heading>
          {today.length === 0 ? (
            <EmptyState
              icon={<CalendarClock size={32} aria-hidden="true" />}
              title={t('noneTitle')}
              description={t('noneBody')}
              isCompact
            />
          ) : (
            today.map((exam) => (
              <HStack key={exam.code} gap={3} vAlign="center" hAlign="between" wrap="wrap">
                <Stack gap={1}>
                  <Text weight="semibold">{exam.title}</Text>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Text type="supporting" color="secondary">
                      {exam.time}
                    </Text>
                    <Badge variant={STATE_VARIANT[exam.state]} label={exam.status} />
                  </HStack>
                </Stack>
                {exam.canJoin ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    label={t('join')}
                    onClick={() => join(exam.code)}
                    isDisabled={pending}
                  />
                ) : null}
              </HStack>
            ))
          )}
        </Stack>
      </Card>
    </div>
  );
}
