'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {PencilLine} from 'lucide-react';
import {PageFrame} from '@/components/layout/PageFrame';
import type {PaperCardView} from './types';

/**
 * Practice (v2 §3), on the Astryx card-grid template (D-137): the page title
 * in the frame, then one card per chapter. Practice is untimed with instant
 * answers; the timed papers are under Tests.
 *
 * A card is a plain `Card`, not a `ClickableCard`: it carries a control of
 * its own (how many questions), and a link cannot hold a radio group.
 */

export function PracticeScreen({
  papers,
  streamName,
}: {
  papers: PaperCardView[];
  streamName: string;
}) {
  const t = useTranslations('practice');

  return (
    <PageFrame title={t('title')} subtitle={t('subtitle', {stream: streamName})} width="wide">
      {papers.length === 0 ? (
        <EmptyState
          icon={<PencilLine size={32} aria-hidden="true" />}
          headingLevel={2}
          title={t('empty.practice.title')}
          description={t('empty.practice.body')}
        />
      ) : (
        <Grid columns={{minWidth: 300, max: 3}} gap={4}>
          {papers.map((paper) => (
            <PaperCard key={paper.id} paper={paper} />
          ))}
        </Grid>
      )}
    </PageFrame>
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
    <Card padding={5} height="100%" data-testid="practice-card">
      <VStack gap={4} height="100%">
        <StackItem size="fill">
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              {paper.meta}
            </Text>
            <Heading level={3}>{paper.title}</Heading>
            <Text color="secondary">{paper.description}</Text>
          </VStack>
        </StackItem>

        {sizes && sizes.length > 1 ? (
          <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
            <Text type="label" color="secondary">
              {t('sessionSize')}
            </Text>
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
          </HStack>
        ) : sizes && sizes.length === 1 ? (
          <Text type="supporting" color="secondary">
            {t('sessionSizeOnly', {count: sizes[0]!})}
          </Text>
        ) : null}

        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Text type="label">{paper.best}</Text>
          <Button
            href={isEmpty ? undefined : (href ?? '/s/practice')}
            variant="primary"
            label={t('start')}
            isDisabled={isEmpty}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
