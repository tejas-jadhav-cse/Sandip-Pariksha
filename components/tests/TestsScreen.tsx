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
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {Text} from '@astryxdesign/core/Text';
import {CalendarRange, FileText, Monitor} from 'lucide-react';
import {startTimedPaperAction} from '@/app/s/(app)/tests/actions';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {useIsPhone} from '@/components/useIsPhone';
import {TESTS_TABS, type TestsTab} from './tabs';

/**
 * The Tests area (v2 §3): three tabs, the tab in `?tab=`.
 *
 * - Mock test: the full board-pattern mock drawn from the blueprint, with
 *   "Build your own" for the custom-mock builder, and the student's record —
 *   how many they have sat, the best and latest score, and the past papers.
 * - Papers: model papers and previous-year papers in ONE list, newest first,
 *   told apart by a badge.
 * - Test series: the series the student's batches are in.
 *
 * Above the tabs, any timed paper still open: Start on Tests resumes it rather
 * than drawing another (UI review, 19 Dec 2026), and this is where the
 * student sees that before pressing anything.
 *
 * Every paper here opens in the board-style exam screen, which a phone cannot
 * show — so on a phone the Start buttons say "Opens on a desktop" instead.
 */

export interface MockCardView {
  title: string;
  meta: string;
  /** "Sat 48 times · best 52 / 80 · latest 47 / 80 so far (Q7/Q8 pending)". */
  record: string | null;
  /** An open full mock whose clock is running: the button resumes it. */
  resume: boolean;
}

export interface MockHistoryView {
  attemptId: string;
  title: string;
  date: string;
  score: string;
  pending: boolean;
}

export interface OpenPaperView {
  attemptId: string;
  title: string;
  /** "1 h 12 min left" or "Not started yet". */
  status: string;
}

export interface PaperCardView {
  id: string;
  kind: 'MODEL' | 'PYQ';
  title: string;
  built: boolean;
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
  /** Why it cannot be started: "Missed — closed on 12 Dec", "Opens in 2 days". */
  reason: string | null;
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
  open,
  mock,
  history,
  papers,
  series,
}: {
  initialTab: TestsTab;
  open: OpenPaperView[];
  mock: MockCardView;
  history: MockHistoryView[];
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
      {open.length > 0 ? <OpenPapers open={open} /> : null}
      {/* Keyed by tab: the chosen panel fades in once, opacity only, the
          moment the tab is clicked (D-154). The indicator is Astryx's. */}
      <VStack key={tab} gap={6} className="motion-fade">
        {tab === 'mock' ? <MockTab mock={mock} history={history} /> : null}
        {tab === 'papers' ? <PapersTab papers={papers} /> : null}
        {tab === 'series' ? <SeriesTab series={series} /> : null}
      </VStack>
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
      const started = await startTimedPaperAction(request);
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
 * In place of Start on a phone: the exam screen is desktop-only (spec §1), and
 * a student should know that before tapping, not after.
 */
function OnDesktopOnly() {
  const t = useTranslations('tests');
  return (
    <HStack gap={1} vAlign="center">
      <Monitor size={16} aria-hidden="true" />
      <Text type="supporting" color="secondary">
        {t('opensOnDesktop')}
      </Text>
    </HStack>
  );
}

/** Timed papers already open: Start resumes them, so they are listed first. */
function OpenPapers({open}: {open: OpenPaperView[]}) {
  const t = useTranslations('tests');
  const isPhone = useIsPhone();
  return (
    <PageSection title={t('continueTitle')} description={t('continueBody')}>
      <Card padding={2}>
        <List hasDividers>
          {open.map((paper) => (
            <ListItem
              key={paper.attemptId}
              label={paper.title}
              description={paper.status}
              endContent={
                isPhone ? (
                  <OnDesktopOnly />
                ) : (
                  <Button
                    href={`/s/exam/${paper.attemptId}`}
                    variant="primary"
                    size="sm"
                    label={t('continue')}
                  />
                )
              }
            />
          ))}
        </List>
      </Card>
    </PageSection>
  );
}

/**
 * The full mock: one paper, so one feature card across the column rather
 * than a lone card in a grid — then the student's own record of it.
 */
function MockTab({mock, history}: {mock: MockCardView; history: MockHistoryView[]}) {
  const t = useTranslations('tests');
  const isPhone = useIsPhone();
  const {start, pending, problem} = useStart();

  return (
    <>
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
            <Text type="label">{mock.record ?? t('notAttempted')}</Text>
            <HStack gap={2} wrap="wrap" vAlign="center">
              <Button href="/s/tests/build" variant="secondary" label={t('buildYourOwn')} />
              {isPhone ? (
                <OnDesktopOnly />
              ) : (
                <Button
                  variant="primary"
                  label={mock.resume ? t('resume') : t('start')}
                  onClick={() => start({kind: 'FULL_MOCK'})}
                  isLoading={pending}
                />
              )}
            </HStack>
          </HStack>
        </VStack>
      </Card>

      {history.length > 0 ? (
        <PageSection title={t('historyTitle')}>
          <Card padding={2}>
            <List hasDividers>
              {history.map((row) => (
                <ListItem
                  key={row.attemptId}
                  href={`/s/result/${row.attemptId}`}
                  label={row.title}
                  description={row.date}
                  endContent={
                    <HStack gap={2} vAlign="center">
                      <Text weight="semibold" hasTabularNumbers>
                        {row.score}
                      </Text>
                      <Badge
                        variant={row.pending ? 'warning' : 'success'}
                        label={row.pending ? t('historyPending') : t('historyChecked')}
                      />
                    </HStack>
                  }
                />
              ))}
            </List>
          </Card>
        </PageSection>
      ) : null}
    </>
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
    // The cards come in turn (D-156).
    <div className="motion-stagger-inner">
      <Grid columns={CARD_COLUMNS} gap={4}>
        {papers.map((paper) => (
          <FixedPaperCard key={paper.id} paper={paper} />
        ))}
      </Grid>
    </div>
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
              <HStack gap={2} wrap="wrap" vAlign="center">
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
  const isPhone = useIsPhone();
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
          <Badge variant="neutral" label={paper.built ? t('badge.practice') : t('badge.model')} />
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
          {isPhone ? (
            <OnDesktopOnly />
          ) : (
            <Button
              variant="primary"
              label={paper.resume ? t('resume') : t('start')}
              onClick={() => start({kind: 'PAPER', paperId: paper.id})}
              isLoading={pending}
            />
          )}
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
            <div className="motion-stagger-inner">
              <Grid columns={CARD_COLUMNS} gap={4}>
                {entry.items.map((item) => (
                  <SeriesItemCard key={item.paperId} item={item} />
                ))}
              </Grid>
            </div>
          </PageSection>
        ))
      )}
    </>
  );
}

function SeriesItemCard({item}: {item: SeriesItemView}) {
  const t = useTranslations('tests');
  const isPhone = useIsPhone();
  const {start, pending, problem} = useStart();

  return (
    <PaperCard
      badge={<Badge variant={STATE_VARIANT[item.state]} label={t(`seriesState.${item.state}`)} />}
      meta={item.meta}
      title={item.title}
      detail={item.window}
      problem={problem}
      footer={item.last ?? item.reason}
      actions={
        item.state !== 'open' ? null : isPhone ? (
          <OnDesktopOnly />
        ) : (
          <Button
            variant="primary"
            label={item.resume ? t('resume') : t('start')}
            onClick={() => start({kind: 'PAPER', paperId: item.paperId})}
            isLoading={pending}
          />
        )
      }
    />
  );
}
