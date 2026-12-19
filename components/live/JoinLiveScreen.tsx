'use client';

import {useEffect, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {TextInput} from '@astryxdesign/core/TextInput';
import {CalendarClock, Monitor} from 'lucide-react';
import {joinLiveAction} from '@/app/s/(app)/live/actions';
import {isTypedCodeComplete} from '@/lib/live/code-format';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {useIsPhone} from '@/components/useIsPhone';
import {Text} from '@astryxdesign/core/Text';

/**
 * "Join a live exam" (v2 §5), a small form on the Astryx page frame (D-137):
 * the code box and its Join button under the title, then today's exams for
 * the class as one list of rows. Join stays disabled until the code is a
 * whole code, and the box shows what one looks like.
 *
 * The list refreshes itself every 30 seconds, so a waiting student sees Join
 * appear when the lobby opens. A live exam is sat on a desktop: on a phone
 * the page says so before anyone taps Join.
 */

/** How often the day's list is read again. */
const REFRESH_MS = 30_000;

export interface TodayRow {
  code: string;
  title: string;
  time: string;
  status: string;
  state: 'upcoming' | 'lobby' | 'live' | 'ended';
  canJoin: boolean;
  /** This student's paper in an exam that has ended. */
  resultId: string | null;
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
  const isPhone = useIsPhone();

  useEffect(() => {
    const id = window.setInterval(() => router.refresh(), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [router]);

  const join = (typed: string) => {
    setError(null);
    startTransition(async () => {
      const outcome = await joinLiveAction(typed);
      if (outcome.ok) router.push(outcome.href);
      else setError(outcome.reason);
    });
  };

  return (
    <PageFrame title={t('title')} subtitle={t('hint')} width="narrow">
      {isPhone ? (
        <Banner
          status="info"
          collapsible={false}
          icon={<Monitor size={16} aria-hidden="true" />}
          title={t('phoneTitle')}
          description={t('phoneBody')}
        />
      ) : null}
      <VStack gap={3}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (isTypedCodeComplete(code)) join(code);
          }}
        >
          <HStack gap={2} vAlign="end">
            <StackItem size="fill">
              <TextInput
                label={t('codeLabel')}
                placeholder={t('placeholder')}
                value={code}
                onChange={(value: string) => {
                  setCode(value);
                  setError(null);
                }}
                size="lg"
                width="100%"
                autoComplete="off"
                hasAutoCorrect={false}
                hasSpellCheck={false}
              />
            </StackItem>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              label={t('join')}
              isDisabled={!isTypedCodeComplete(code)}
              isLoading={pending}
            />
          </HStack>
        </form>
        {error ? <Banner status="error" title={t(`error.${error}`)} collapsible={false} /> : null}
      </VStack>

      <PageSection title={t('today')}>
        {today.length === 0 ? (
          <Card padding={5}>
            <EmptyState
              icon={<CalendarClock size={32} aria-hidden="true" />}
              title={t('noneTitle')}
              description={t('noneBody')}
              isCompact
            />
          </Card>
        ) : (
          <Card padding={2}>
            <List hasDividers>
              {today.map((exam) => (
                <ListItem
                  key={exam.code}
                  label={exam.title}
                  description={exam.time}
                  endContent={
                    <HStack gap={2} vAlign="center">
                      <Badge variant={STATE_VARIANT[exam.state]} label={exam.status} />
                      {exam.canJoin && isPhone ? (
                        <Text type="supporting" color="secondary">
                          {t('joinOnDesktop')}
                        </Text>
                      ) : exam.canJoin ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          label={t('join')}
                          onClick={() => join(exam.code)}
                          isLoading={pending}
                        />
                      ) : exam.resultId ? (
                        <Button
                          href={`/s/result/${exam.resultId}`}
                          variant="secondary"
                          size="sm"
                          label={t('seeResult')}
                        />
                      ) : null}
                    </HStack>
                  }
                />
              ))}
            </List>
          </Card>
        )}
      </PageSection>
    </PageFrame>
  );
}
