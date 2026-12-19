'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Monitor} from 'lucide-react';
import {useIsPhone} from '@/components/useIsPhone';
import type {StudentHomeView} from './types';

/**
 * Today's live exam on Home (spec §12.2).
 *
 * The lobby and the exam are desktop-only (spec §1), so a phone is told where
 * to join from rather than offered a button that leads to a refusal. Before
 * the start the lobby takes students whenever they arrive, as `/s/live` says;
 * after it, only a student already writing goes back in (spec §15), and
 * everyone else is told why there is no button.
 */
export function HomeLiveExam({exam}: {exam: NonNullable<StudentHomeView['liveExam']>}) {
  const t = useTranslations('home');
  const isPhone = useIsPhone();

  const badge =
    exam.state === 'live' ? (
      <Badge variant="red" label={t('liveNow')} />
    ) : exam.state === 'lobby' ? (
      <Badge variant="yellow" label={t('liveLobbyOpen')} />
    ) : (
      <Badge variant="blue" label={t('liveToday')} />
    );

  const action = isPhone ? (
    <HStack gap={2} vAlign="center">
      <Monitor size={16} aria-hidden="true" />
      <Text color="secondary">{t('liveDesktopOnly')}</Text>
    </HStack>
  ) : exam.canEnter ? (
    <Button
      href={`/s/live/${exam.code}`}
      variant="primary"
      size="lg"
      label={exam.state === 'live' ? t('liveBackToPaper') : t('openLobby')}
    />
  ) : (
    <Text color="secondary">{t('liveStartedNoEntry', {at: exam.scheduledAt})}</Text>
  );

  return (
    <Card padding={5}>
      <HStack gap={5} vAlign="center" hAlign="between" wrap="wrap">
        <VStack gap={2}>
          <HStack gap={2}>{badge}</HStack>
          <Heading level={2}>{exam.title}</Heading>
          <Text color="secondary">
            {t('liveMeta', {
              at: exam.scheduledAt,
              marks: exam.totalMarks,
              minutes: exam.durationMin ?? 0,
            })}
          </Text>
        </VStack>
        {action}
      </HStack>
    </Card>
  );
}
