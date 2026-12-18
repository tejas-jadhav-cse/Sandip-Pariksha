'use client';

import {type ReactNode, useState, useTransition} from 'react';
import {usePathname, useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {Text} from '@astryxdesign/core/Text';
import {CalendarRange, FileText} from 'lucide-react';
import {startPracticeAction} from '@/app/s/(app)/practice/actions';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {TESTS_TABS, type TestsTab} from './tabs';

/**
 * The Tests area (v2 §3): three tabs, the tab in `?tab=`.
 *
 * - Mock test: the full board-pattern mock drawn from the blueprint, with
 *   "Build your own" for the custom-mock builder.
 * - Papers: model papers and previous-year papers in ONE list, newest first,
 *   told apart by a badge.
 * - Test series: the series the student's batches are in.
 *
 * Every paper here opens in the board-style exam screen.
 *
 * On the Astryx library template (D-137): the shared page frame with the tabs
 * in its header, and the papers as a card grid. Each card's actions sit at
 * its foot, level across a row of cards however long the titles run.
 */

export interface MockCardView {
  title: string;
  meta: string;
  best: string;
}

export interface PaperCardView {
  id: string;
  kind: 'MODEL' | 'PYQ';
  title: string;
  pyqYear: string | null;
  meta: string;
  last: string | null;
  resume: boolean;
  /** The original paper as a PDF, to download (D-126). */
  hasPdf: boolean;
}

export interface SeriesItemView {
  paperId: string;
  title: string;
  meta: string;
  window: string;
  state: 'upcoming' | 'open' | 'closed' | 'done';
  last: string | null;
  resume: boolean;
}

export interface SeriesView {
  id: string;
  name: string;
  items: SeriesItemView[];
}

/** The library template's card grid: three across on a desktop, one on a phone. */
const CARD_COLUMNS = {minWidth: 300, max: 3} as const;

export function TestsScreen({
  initialTab,
  mock,
  papers,
  series,
}: {
  initialTab: TestsTab;
  mock: MockCardView;
  papers: PaperCardView[];
  series: SeriesView[];
}) {
  const t = useTranslations('tests');
  const router = useRouter();
  const pathname = usePathname();
  const [tab, setTab] = useState<TestsTab>(initialTab);

  const choose = (value: string) => {
    const next = value as TestsTab;
    setTab(next);
    router.replace(next === 'mock' ? pathname : `${pathname}?tab=${next}`, {scroll: false});
  };

  return (
    <PageFrame
      title={t('title')}
      subtitle={t('subtitle')}
      width="default"
      tabs={
        <TabList value={tab} onChange={choose} overflow="auto">
          {TESTS_TABS.map((value) => (
            <Tab key={value} value={value} label={t(`tab.${value}`)} />
          ))}
        </TabList>
      }
    >
      {tab === 'mock' ? <MockTab mock={mock} /> : null}
      {tab === 'papers' ? <PapersTab papers={papers} /> : null}
      {tab === 'series' ? <SeriesTab series={series} /> : null}
    </PageFrame>
  );
}

function useStart() {
  const t = useTranslations('tests');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);

  const start = (request: {kind: 'FULL_MOCK'} | {kind: 'PAPER'; paperId: string}) => {
    setProblem(null);
    startTransition(async () => {
      const started = await startPracticeAction(request);
      if (!started.ok) {
        setProblem(started.reason === 'short' ? t('shortBank') : t('cannotStart'));
        return;
      }
      router.push(`/s/exam/${started.attemptId}`);
    });
  };

  return {start, pending, problem};
}

/** Why a paper did not start, in the card it was started from. */
function Problem({text}: {text: string | null}) {
  return text ? <Banner status="warning" collapsible={false} title={text} /> : null;
}

/**
 * The full mock: one paper, so one feature card across the column rather
 * than a lone card in a grid.
 */
function MockTab({mock}: {mock: MockCardView}) {
  const t = useTranslations('tests');
  const {start, pending, problem} = useStart();

  return (
    <Card padding={5}>
      <VStack gap={4}>
        <VStack gap={2}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge variant="neutral" label={t('boardPattern')} />
            <Text type="supporting" color="secondary">
              {mock.meta}
            </Text>
          </HStack>
          <Heading level={2}>{mock.title}</Heading>
          <Text color="secondary">{t('mockDescription')}</Text>
        </VStack>
        <Problem text={problem} />
        <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
          <Text type="label">{mock.best}</Text>
          <HStack gap={2} wrap="wrap">
            <Button href="/s/tests/build" variant="secondary" label={t('buildYourOwn')} />
            <Button
              variant="primary"
              label={t('start')}
              onClick={() => start({kind: 'FULL_MOCK'})}
              isDisabled={pending}
            />
          </HStack>
        </HStack>
      </VStack>
    </Card>
  );
}

function PapersTab({papers}: {papers: PaperCardView[]}) {
  const t = useTranslations('tests');
  if (papers.length === 0) {
    return (
      <EmptyState
        icon={<FileText size={32} aria-hidden="true" />}
        title={t('empty.papers.title')}
        description={t('empty.papers.body')}
        headingLevel={2}
      />
    );
  }
  return (
    <Grid columns={CARD_COLUMNS} gap={4}>
      {papers.map((paper) => (
        <FixedPaperCard key={paper.id} paper={paper} />
      ))}
    </Grid>
  );
}

/**
 * A card in the grid: what it is and its size on top, the title, then the
 * score and the actions pinned to the foot.
 */
function PaperCard({
  badge,
  meta,
  title,
  detail,
  problem,
  footer,
  actions,
  testId,
}: {
  badge: ReactNode;
  meta: string;
  title: string;
  detail?: string;
  problem: string | null;
  footer: string | null;
  actions: ReactNode;
  testId?: string;
}) {
  return (
    <Card padding={5} data-testid={testId}>
      <VStack gap={4} height="100%">
        <StackItem size="fill">
          <VStack gap={2}>
            <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
              {badge}
              <Text type="supporting" color="secondary">
                {meta}
              </Text>
            </HStack>
            {/* Level 3: a card title in a grid (D-120). */}
            <Heading level={3}>{title}</Heading>
            {detail ? (
              <Text type="supporting" color="secondary">
                {detail}
              </Text>
            ) : null}
          </VStack>
        </StackItem>
        <Problem text={problem} />
        {footer || actions ? (
          <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
            <Text type="supporting" color="secondary">
              {footer ?? ''}
            </Text>
            {actions ? (
              <HStack gap={2} wrap="wrap">
                {actions}
              </HStack>
            ) : null}
          </HStack>
        ) : null}
      </VStack>
    </Card>
  );
}

function FixedPaperCard({paper}: {paper: PaperCardView}) {
  const t = useTranslations('tests');
  const {start, pending, problem} = useStart();

  return (
    <PaperCard
      testId="paper-card"
      badge={
        paper.kind === 'PYQ' ? (
          <Badge
            variant="info"
            label={paper.pyqYear ? t('badge.pyqYear', {year: paper.pyqYear}) : t('badge.pyq')}
          />
        ) : (
          <Badge variant="neutral" label={t('badge.model')} />
        )
      }
      meta={paper.meta}
      title={paper.title}
      problem={problem}
      footer={paper.last ?? t('notAttempted')}
      actions={
        <>
          {paper.hasPdf ? (
            <Button
              href={`/api/papers/${paper.id}/pdf`}
              variant="secondary"
              label={t('downloadPdf')}
            />
          ) : null}
          <Button
            variant="primary"
            label={paper.resume ? t('resume') : t('start')}
            onClick={() => start({kind: 'PAPER', paperId: paper.id})}
            isDisabled={pending}
          />
        </>
      }
    />
  );
}

const STATE_VARIANT = {
  open: 'success',
  upcoming: 'warning',
  closed: 'neutral',
  done: 'info',
} as const;

function SeriesTab({series}: {series: SeriesView[]}) {
  const t = useTranslations('tests');

  return (
    <>
      <Text color="secondary">{t('seriesExplain')}</Text>
      {series.length === 0 ? (
        <EmptyState
          icon={<CalendarRange size={32} aria-hidden="true" />}
          title={t('empty.series.title')}
          description={t('empty.series.body')}
          headingLevel={2}
        />
      ) : (
        series.map((entry) => (
          <PageSection key={entry.id} title={entry.name}>
            <Grid columns={CARD_COLUMNS} gap={4}>
              {entry.items.map((item) => (
                <SeriesItemCard key={item.paperId} item={item} />
              ))}
            </Grid>
          </PageSection>
        ))
      )}
    </>
  );
}

function SeriesItemCard({item}: {item: SeriesItemView}) {
  const t = useTranslations('tests');
  const {start, pending, problem} = useStart();

  return (
    <PaperCard
      badge={<Badge variant={STATE_VARIANT[item.state]} label={t(`seriesState.${item.state}`)} />}
      meta={item.meta}
      title={item.title}
      detail={item.window}
      problem={problem}
      footer={item.last}
      actions={
        item.state === 'open' ? (
          <Button
            variant="primary"
            label={item.resume ? t('resume') : t('start')}
            onClick={() => start({kind: 'PAPER', paperId: item.paperId})}
            isDisabled={pending}
          />
        ) : null
      }
    />
  );
}
