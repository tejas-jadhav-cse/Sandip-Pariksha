'use client';

import {useState} from 'react';
import Link from 'next/link';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {PencilLine} from 'lucide-react';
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
    return (
      <EmptyState
        icon={<PencilLine size={32} aria-hidden="true" />}
        title={t('empty.practice.title')}
        description={t('empty.practice.body')}
      />
    );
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
  const sizes = paper.sessionSizes;
  const [size, setSize] = useState<number | null>(sizes?.[0] ?? null);
  // A chapter with nothing approved cannot be started (D-125).
  const isEmpty = sizes !== undefined && sizes.length === 0;
  const href = paper.href && size !== null && sizes ? `${paper.href}&count=${size}` : paper.href;

  return (
    <Card padding={5} className={styles.paperCard} data-testid="practice-card">
      <Stack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Badge variant={KIND_VARIANT[paper.kind]} label={t(`kind.${paper.kind}`)} />
          <Text color="secondary" type="supporting">
            {paper.meta}
          </Text>
        </HStack>

        <Heading level={3}>{paper.title}</Heading>
        <Text color="secondary">{paper.description}</Text>

        {sizes && sizes.length > 1 ? (
          <SegmentedControl
            label={t('sessionSize')}
            size="sm"
            value={String(size)}
            onChange={(value) => setSize(Number(value))}
          >
            {sizes.map((option) => (
              <SegmentedControlItem
                key={option}
                value={String(option)}
                label={t('sessionSizeOption', {count: option})}
              />
            ))}
          </SegmentedControl>
        ) : sizes && sizes.length === 1 ? (
          <Text type="supporting" color="secondary">
            {t('sessionSizeOnly', {count: sizes[0]!})}
          </Text>
        ) : null}

        <HStack gap={2} vAlign="center" hAlign="between" className={styles.cardFoot}>
          <Text weight="semibold" type="supporting">
            {paper.best}
          </Text>
          {isEmpty ? (
            <Button variant="primary" label={t('start')} size="sm" isDisabled />
          ) : (
            <Button
              as={Link}
              href={href ?? '/s/practice'}
              variant="primary"
              label={t('start')}
              size="sm"
            />
          )}
        </HStack>
      </Stack>
    </Card>
  );
}
