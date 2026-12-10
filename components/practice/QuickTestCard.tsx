'use client';

import {useState, useTransition} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {practiceViewAction, startPracticeAction} from '@/app/s/(app)/practice/actions';
import {PracticeRunner} from './PracticeRunner';
import type {RunnerView} from './types';

/**
 * The quick test on a concept page (design/StudentChapter.dc.html).
 *
 * It starts on a button rather than on page load. Five questions drawn from
 * the bank is a real paper with a real attempt behind it, and a student who
 * opened a concept to read the mind map should not leave a half-finished test
 * behind them in the records.
 */

type State =
  | {phase: 'idle'}
  | {phase: 'running'; view: RunnerView}
  | {phase: 'thin'; have: number}
  | {phase: 'none'};

export function QuickTestCard({conceptId, conceptName}: {conceptId: string; conceptName: string}) {
  const t = useTranslations('practice');
  const [state, setState] = useState<State>({phase: 'idle'});
  const [pending, startTransition] = useTransition();

  const start = () => {
    startTransition(async () => {
      const started = await startPracticeAction({kind: 'QUICK', conceptId});
      if (!started.ok) {
        setState({phase: 'none'});
        return;
      }
      const view = await practiceViewAction(started.attemptId);
      if (!view) {
        setState({phase: 'none'});
        return;
      }
      setState(
        view.questions.length === 0
          ? {phase: 'none'}
          : {phase: 'running', view: view as RunnerView},
      );
    });
  };

  return (
    <Card padding={6}>
      {state.phase === 'running' ? (
        <PracticeRunner
          view={state.view}
          heading={t('quickTestTitle', {name: conceptName})}
          onDone={start}
        />
      ) : (
        <Stack gap={3}>
          <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
            <Heading level={3}>{t('quickTestTitle', {name: conceptName})}</Heading>
            <Text color="secondary" type="supporting">
              {t('quickTestMeta')}
            </Text>
          </HStack>

          {state.phase === 'none' ? (
            <Text color="secondary">{t('quickTestEmpty')}</Text>
          ) : (
            <Text color="secondary">{t('quickTestBlurb')}</Text>
          )}

          <HStack gap={2}>
            <Button
              label={state.phase === 'none' ? t('tryAgain') : t('startQuickTest')}
              onClick={start}
              isDisabled={pending}
            />
          </HStack>
        </Stack>
      )}
    </Card>
  );
}
