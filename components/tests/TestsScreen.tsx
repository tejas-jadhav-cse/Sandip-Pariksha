'use client';

import {useState, useTransition} from 'react';
import Link from 'next/link';
import {usePathname, useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {Text} from '@astryxdesign/core/Text';
import {CalendarRange, FileText} from 'lucide-react';
import {startPracticeAction} from '@/app/s/(app)/practice/actions';
import styles from '@/components/practice/Practice.module.css';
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
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('subtitle')}</Text>
      </Stack>

      <TabList value={tab} onChange={choose} hasDivider overflow="auto">
        {TESTS_TABS.map((value) => (
          <Tab key={value} value={value} label={t(`tab.${value}`)} />
        ))}
      </TabList>

      {tab === 'mock' ? <MockTab mock={mock} /> : null}
      {tab === 'papers' ? <PapersTab papers={papers} /> : null}
      {tab === 'series' ? <SeriesTab series={series} /> : null}
    </Stack>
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

function MockTab({mock}: {mock: MockCardView}) {
  const t = useTranslations('tests');
  const {start, pending, problem} = useStart();

  return (
    <Card padding={5} className={styles.paperCard}>
      <Stack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Badge variant="neutral" label={t('boardPattern')} />
          <Text color="secondary" type="supporting">
            {mock.meta}
          </Text>
        </HStack>
        <Heading level={3}>{mock.title}</Heading>
        <Text color="secondary">{t('mockDescription')}</Text>
        {problem ? (
          <Text color="secondary" type="supporting">
            {problem}
          </Text>
        ) : null}
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap" className={styles.cardFoot}>
          <Text weight="semibold" type="supporting">
            {mock.best}
          </Text>
          <HStack gap={2} wrap="wrap">
            <Button
              as={Link}
              href="/s/tests/build"
              variant="secondary"
              size="sm"
              label={t('buildYourOwn')}
            />
            <Button
              variant="primary"
              size="sm"
              label={t('start')}
              onClick={() => start({kind: 'FULL_MOCK'})}
              isDisabled={pending}
            />
          </HStack>
        </HStack>
      </Stack>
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
      />
    );
  }
  return (
    <Stack gap={4} className={styles.paperGrid}>
      {papers.map((paper) => (
        <FixedPaperCard key={paper.id} paper={paper} />
      ))}
    </Stack>
  );
}

function FixedPaperCard({paper}: {paper: PaperCardView}) {
  const t = useTranslations('tests');
  const {start, pending, problem} = useStart();

  return (
    <Card padding={5} className={styles.paperCard} data-testid="paper-card">
      <Stack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          {paper.kind === 'PYQ' ? (
            <Badge
              variant="info"
              label={paper.pyqYear ? t('badge.pyqYear', {year: paper.pyqYear}) : t('badge.pyq')}
            />
          ) : (
            <Badge variant="neutral" label={t('badge.model')} />
          )}
          <Text color="secondary" type="supporting">
            {paper.meta}
          </Text>
        </HStack>
        <Heading level={3}>{paper.title}</Heading>
        {problem ? (
          <Text color="secondary" type="supporting">
            {problem}
          </Text>
        ) : null}
        <HStack gap={2} vAlign="center" hAlign="between" className={styles.cardFoot}>
          <Text weight="semibold" type="supporting">
            {paper.last ?? t('notAttempted')}
          </Text>
          <HStack gap={2} wrap="wrap">
            {paper.hasPdf ? (
              <Button
                href={`/api/papers/${paper.id}/pdf`}
                variant="secondary"
                size="sm"
                label={t('downloadPdf')}
              />
            ) : null}
            <Button
              variant="primary"
              size="sm"
              label={paper.resume ? t('resume') : t('start')}
              onClick={() => start({kind: 'PAPER', paperId: paper.id})}
              isDisabled={pending}
            />
          </HStack>
        </HStack>
      </Stack>
    </Card>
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
    <Stack gap={5}>
      <Text color="secondary">{t('seriesExplain')}</Text>
      {series.length === 0 ? (
        <EmptyState
          icon={<CalendarRange size={32} aria-hidden="true" />}
          title={t('empty.series.title')}
          description={t('empty.series.body')}
        />
      ) : (
        series.map((entry) => (
          <Stack key={entry.id} gap={3}>
            <Heading level={2}>{entry.name}</Heading>
            <Stack gap={4} className={styles.paperGrid}>
              {entry.items.map((item) => (
                <SeriesItemCard key={item.paperId} item={item} />
              ))}
            </Stack>
          </Stack>
        ))
      )}
    </Stack>
  );
}

function SeriesItemCard({item}: {item: SeriesItemView}) {
  const t = useTranslations('tests');
  const {start, pending, problem} = useStart();

  return (
    <Card padding={5} className={styles.paperCard}>
      <Stack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Badge variant={STATE_VARIANT[item.state]} label={t(`seriesState.${item.state}`)} />
          <Text color="secondary" type="supporting">
            {item.meta}
          </Text>
        </HStack>
        <Heading level={3}>{item.title}</Heading>
        <Text color="secondary" type="supporting">
          {item.window}
        </Text>
        {problem ? (
          <Text color="secondary" type="supporting">
            {problem}
          </Text>
        ) : null}
        <HStack gap={2} vAlign="center" hAlign="between" className={styles.cardFoot}>
          <Text weight="semibold" type="supporting">
            {item.last ?? ''}
          </Text>
          {item.state === 'open' ? (
            <Button
              variant="primary"
              size="sm"
              label={item.resume ? t('resume') : t('start')}
              onClick={() => start({kind: 'PAPER', paperId: item.paperId})}
              isDisabled={pending}
            />
          ) : null}
        </HStack>
      </Stack>
    </Card>
  );
}
