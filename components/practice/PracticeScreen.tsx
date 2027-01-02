'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {List, ListItem} from '@astryxdesign/core/List';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {PencilLine} from 'lucide-react';
import {DIFFICULTIES, type Difficulty} from '@/lib/engine/difficulty';
import {accuracyBand} from '@/lib/analytics/readiness';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import type {PaperCardView} from './types';

/**
 * Practice (v2 §3), on the Astryx card-grid template (D-137): the page title
 * in the frame, then one card per chapter, then the two other ways in — by
 * question type, and the student's weak concepts. Practice is untimed with
 * the answer after each question; the timed papers are under Tests.
 *
 * A chapter card is a plain `Card`, not a `ClickableCard`: it carries a
 * control of its own (how many questions), and a link cannot hold a radio
 * group.
 */

export interface PracticeTypeView {
  type: string;
  /** "Q1". */
  code: string;
  name: string;
  /** 0–1, or null when never tried. */
  accuracy: number | null;
}

export interface PracticeWeakView {
  code: string;
  name: string;
  chapterName: string;
  accuracy: number;
}

/** Coloured as Home and My progress colour accuracy. */
const BAND_VARIANT = {none: 'neutral', low: 'error', mid: 'warning', high: 'success'} as const;

function conceptSession(codes: readonly string[]): string {
  return `/s/practice/session?concept=${codes.map(encodeURIComponent).join(',')}`;
}

type Level = 'ANY' | Difficulty;

export function PracticeScreen({
  papers,
  streamName,
  types,
  weak,
}: {
  papers: PaperCardView[];
  streamName: string;
  types: PracticeTypeView[];
  weak: PracticeWeakView[];
}) {
  const t = useTranslations('practice');
  const [level, setLevel] = useState<Level>('ANY');
  /** Every way into a session keeps to the difficulty chosen at the top. */
  const atLevel = (href: string) => (level === 'ANY' ? href : `${href}&level=${level}`);
  const percent = (value: number) => `${Math.round(value * 100)}%`;

  return (
    <PageFrame title={t('title')} subtitle={t('subtitle', {stream: streamName})} width="wide">
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Text type="label">{t('level')}</Text>
        <SegmentedControl
          label={t('level')}
          value={level}
          onChange={(value) => setLevel(value as Level)}
        >
          {(['ANY', ...DIFFICULTIES] as const).map((option) => (
            <SegmentedControlItem key={option} value={option} label={t(`levelOption.${option}`)} />
          ))}
        </SegmentedControl>
      </HStack>

      {papers.length === 0 ? (
        <EmptyState
          icon={<PencilLine size={32} aria-hidden="true" />}
          headingLevel={2}
          title={t('empty.practice.title')}
          description={t('empty.practice.body')}
        />
      ) : (
        <PageSection title={t('byChapter')}>
          <Grid columns={{minWidth: 300, max: 3}} gap={4}>
            {papers.map((paper) => (
              <PaperCard key={paper.id} paper={paper} atLevel={atLevel} />
            ))}
          </Grid>
        </PageSection>
      )}

      <Grid columns={{minWidth: 320, max: 2}} gap={6}>
        <PageSection title={t('byType')} description={t('byTypeNote')}>
          <Card padding={2}>
            <List hasDividers>
              {types.map((type) => (
                <ListItem
                  key={type.type}
                  href={atLevel(`/s/practice/session?type=${type.type}`)}
                  label={`${type.code} · ${type.name}`}
                  endContent={
                    type.accuracy === null ? (
                      <Text type="supporting" color="secondary">
                        {t('notTried')}
                      </Text>
                    ) : (
                      <Badge
                        variant={BAND_VARIANT[accuracyBand(type.accuracy)]}
                        label={percent(type.accuracy)}
                      />
                    )
                  }
                />
              ))}
            </List>
          </Card>
        </PageSection>

        <PageSection title={t('weakTitle')} description={t('weakNote')}>
          <Card padding={weak.length === 0 ? 5 : 2}>
            {weak.length === 0 ? (
              <Text color="secondary">{t('weakEmpty')}</Text>
            ) : (
              <VStack gap={2}>
                <List hasDividers>
                  {weak.map((concept) => (
                    <ListItem
                      key={concept.code}
                      href={atLevel(conceptSession([concept.code]))}
                      label={concept.name}
                      description={concept.chapterName}
                      endContent={
                        <Badge
                          variant={BAND_VARIANT[accuracyBand(concept.accuracy)]}
                          label={percent(concept.accuracy)}
                        />
                      }
                    />
                  ))}
                </List>
                <HStack padding={2}>
                  <Button
                    href={atLevel(conceptSession(weak.map((concept) => concept.code)))}
                    variant="secondary"
                    label={t('practiseWeak', {count: weak.length})}
                  />
                </HStack>
              </VStack>
            )}
          </Card>
        </PageSection>
      </Grid>
    </PageFrame>
  );
}

function PaperCard({
  paper,
  atLevel,
}: {
  paper: PaperCardView;
  atLevel: (href: string) => string;
}) {
  const t = useTranslations('practice');
  const sizes = paper.sessionSizes;
  const [size, setSize] = useState<number | null>(sizes?.[0] ?? null);
  // A chapter with nothing approved cannot be started (D-125): it says so
  // where the button would be.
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
          {isEmpty ? (
            <Text type="label" color="secondary">
              {t('noQuestionsYet')}
            </Text>
          ) : (
            <>
              <Text type="label">{paper.best}</Text>
              <Button href={href ? atLevel(href) : '/s/practice'} variant="primary" label={t('start')} />
            </>
          )}
        </HStack>
      </VStack>
    </Card>
  );
}
