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
 * Practice on one concept (design/StudentChapter.dc.html).
 *
 * Two lengths of the same thing: five questions for a quick check after
 * reading, ten when a student means to work the concept properly. Both draw
 * from this concept alone — the button sits on this concept's card, so going
 * wider would be a surprise. The round-robin across several concepts in
 * `generateConceptTest` is for the weak-concepts list on `/s` (M10).
 *
 * Neither starts on page load. Drawing questions creates a real attempt, and a
 * student who opened a concept to read its explanation should not leave a
 * half-finished test behind them in the records.
 */

type Kind = 'QUICK' | 'CONCEPT';

type State = {phase: 'idle'} | {phase: 'running'; kind: Kind; view: RunnerView} | {phase: 'none'};

export function ConceptPracticeCard({
  conceptId,
  conceptName,
}: {
  conceptId: string;
  conceptName: string;
}) {
  const t = useTranslations('practice');
  const [state, setState] = useState<State>({phase: 'idle'});
  const [pending, startTransition] = useTransition();

  const start = (kind: Kind) => {
    startTransition(async () => {
      const started = await startPracticeAction(
        kind === 'QUICK' ? {kind, conceptId} : {kind, conceptIds: [conceptId]},
      );
      if (!started.ok) {
        setState({phase: 'none'});
        return;
      }
      const view = await practiceViewAction(started.attemptId);
      setState(
        !view || view.questions.length === 0
          ? {phase: 'none'}
          : {phase: 'running', kind, view: view as RunnerView},
      );
    });
  };

  if (state.phase === 'running') {
    return (
      <Card padding={6}>
        <PracticeRunner
          view={state.view}
          heading={t(state.kind === 'QUICK' ? 'quickTestTitle' : 'conceptTestTitle', {
            name: conceptName,
          })}
          onDone={() => start(state.kind)}
        />
      </Card>
    );
  }

  return (
    <Card padding={6}>
      <Stack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Heading level={3}>{t('quickTestTitle', {name: conceptName})}</Heading>
          <Text color="secondary" type="supporting">
            {t('quickTestMeta')}
          </Text>
        </HStack>

        <Text color="secondary">
          {state.phase === 'none' ? t('quickTestEmpty') : t('quickTestBlurb')}
        </Text>

        <HStack gap={2} wrap="wrap">
          <Button
            variant="primary"
            label={state.phase === 'none' ? t('tryAgain') : t('startQuickTest')}
            onClick={() => start('QUICK')}
            isDisabled={pending}
          />
          <Button
            variant="secondary"
            label={t('startConceptTest')}
            onClick={() => start('CONCEPT')}
            isDisabled={pending}
          />
        </HStack>
      </Stack>
    </Card>
  );
}
