'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {startPracticeAction} from '@/app/s/(app)/practice/actions';
import styles from './Practice.module.css';
import type {PaperCardView, PaperKindCode} from './types';

/**
 * Practice — design/StudentPractice.dc.html's practice tab, now a page of its
 * own (v2 §3). Practice is untimed with instant answers; the timed papers are
 * under Tests.
 */

/** The design's badge colours, by paper kind. */
const KIND_VARIANT: Record<PaperKindCode, 'neutral' | 'info' | 'purple' | 'success' | 'warning'> = {
  FULL_MOCK: 'neutral',
  CUSTOM: 'neutral',
  PYQ: 'info',
  MODEL: 'purple',
  SERIES: 'warning',
  LIVE: 'warning',
  CHAPTER: 'success',
  CONCEPT: 'success',
  QUICK: 'success',
  PRACTICE: 'success',
};

export function PracticeScreen({
  papers,
  streamName,
}: {
  papers: PaperCardView[];
  streamName: string;
}) {
  const t = useTranslations('practice');

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('subtitle', {stream: streamName})}</Text>
      </Stack>
      <PaperList papers={papers} />
    </Stack>
  );
}

function PaperList({papers}: {papers: PaperCardView[]}) {
  const t = useTranslations('practice');

  if (papers.length === 0) {
    return <EmptyState title={t('empty.practice.title')} description={t('empty.practice.body')} />;
  }

  return (
    <Stack gap={4} className={styles.paperGrid}>
      {papers.map((paper) => (
        <PaperCard key={paper.id} paper={paper} />
      ))}
    </Stack>
  );
}

function PaperCard({paper}: {paper: PaperCardView}) {
  const t = useTranslations('practice');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  const open = () => {
    if (paper.href) {
      router.push(paper.href);
      return;
    }

    // A generated paper is built when the student asks for it, not before: the
    // draw depends on what they have already seen (spec §8.1).
    setProblem(null);
    startTransition(async () => {
      const started = await startPracticeAction(requestFor(paper));
      if (!started.ok) {
        setProblem(
          started.reason === 'short'
            ? t('shortBank', {
                cells: started.shortCells
                  .map((cell) => t('shortCell', {chapter: cell.chapterCode, section: cell.section}))
                  .join(', '),
              })
            : t('cannotBuild'),
        );
        return;
      }
      router.push(
        paper.examScreen ? `/s/exam/${started.attemptId}` : `/s/practice/run/${started.attemptId}`,
      );
    });
  };

  return (
    <Card padding={5} className={styles.paperCard}>
      <Stack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Badge variant={KIND_VARIANT[paper.kind]} label={t(`kind.${paper.kind}`)} />
          <Text color="secondary" type="supporting">
            {paper.meta}
          </Text>
        </HStack>

        <Heading level={2}>{paper.title}</Heading>
        <Text color="secondary">{paper.description}</Text>

        {problem ? (
          <Text color="secondary" type="supporting">
            {problem}
          </Text>
        ) : null}

        <HStack gap={2} vAlign="center" hAlign="between" className={styles.cardFoot}>
          <Text weight="semibold" type="supporting">
            {paper.best}
          </Text>
          <Button
            variant="primary"
            label={t('start')}
            onClick={open}
            isDisabled={pending}
            size="sm"
          />
        </HStack>
      </Stack>
    </Card>
  );
}

/** A card's id carries what to build, because nothing exists until it is asked for. */
function requestFor(paper: PaperCardView) {
  if (paper.id === 'full-mock') return {kind: 'FULL_MOCK'};
  if (paper.id === 'mistakes') return {kind: 'PRACTICE'};
  if (paper.id.startsWith('chapter:')) {
    return {kind: 'CHAPTER', chapterCode: paper.id.slice('chapter:'.length)};
  }
  return {kind: 'FULL_MOCK'};
}
