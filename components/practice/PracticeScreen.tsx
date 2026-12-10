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
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {Text} from '@astryxdesign/core/Text';
import {startPracticeAction} from '@/app/s/(app)/practice/actions';
import type {Blueprint} from '@/lib/engine/blueprint';
import {CustomMockBuilder} from './CustomMockBuilder';
import styles from './Practice.module.css';
import type {CustomChapterView, PaperCardView, PaperKindCode} from './types';

/**
 * Practice and tests — design/StudentPractice.dc.html.
 *
 * Six tabs, and three of them are honestly empty at launch: model papers, past
 * papers and test series are faculty-built (spec §12.3, M9), so the tab says
 * what it is waiting for rather than hiding itself. A student who has been
 * told there will be past papers should find the place they will appear.
 */

export type PracticeTab = 'practice' | 'mocks' | 'model' | 'pyq' | 'series' | 'custom';

const TABS: readonly PracticeTab[] = ['practice', 'mocks', 'model', 'pyq', 'series', 'custom'];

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
  blueprint,
  chapters,
  papers,
  streamName,
  initialTab,
}: {
  blueprint: Blueprint;
  chapters: CustomChapterView[];
  papers: Record<PracticeTab, PaperCardView[]>;
  streamName: string;
  initialTab: PracticeTab;
}) {
  const t = useTranslations('practice');
  const [tab, setTab] = useState<PracticeTab>(initialTab);

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('subtitle', {stream: streamName})}</Text>
      </Stack>

      <TabList
        value={tab}
        onChange={(value: string) => setTab(value as PracticeTab)}
        hasDivider
        overflow="auto"
      >
        {TABS.map((value) => (
          <Tab key={value} value={value} label={t(`tab.${value}`)} />
        ))}
      </TabList>

      {tab === 'custom' ? (
        <CustomMockBuilder blueprint={blueprint} chapters={chapters} />
      ) : (
        <PaperList tab={tab} papers={papers[tab]} />
      )}
    </Stack>
  );
}

function PaperList({tab, papers}: {tab: PracticeTab; papers: PaperCardView[]}) {
  const t = useTranslations('practice');

  if (papers.length === 0) {
    return <EmptyState title={t(`empty.${tab}.title`)} description={t(`empty.${tab}.body`)} />;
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
