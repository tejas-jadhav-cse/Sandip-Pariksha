'use client';

import {useMemo, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  type TableColumn,
  type TableSortState,
  proportional,
  useTableRowExpansion,
  useTableSortable,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {Columns} from '@/components/analytics/Chart';
import {PageSection} from '@/components/layout/PageFrame';
import {type QuestionSortKey, correctTone, sortQuestionRows} from '@/lib/live/control-room';
import type {
  QuestionAnalysis,
  QuestionStat,
  ScoreDistribution,
  ShownAnswer,
} from '@/lib/live/question-analysis';
import styles from './Live.module.css';

/**
 * The exam report's question analysis, in the control room once the exam
 * has ended (spec §14.3: score distribution, % correct per question, the
 * most-chosen wrong option).
 *
 * Read by the page with the results, from every submitted paper — packed or
 * not — so it is the same whether the teacher opens it a minute after the
 * end or a week later. Paper order by default; sorting by % correct puts
 * the questions the class found hardest at the top, and a row opens to show
 * the question, its answer and the wrong answers students gave instead.
 */

/** The table's row: a question's figures, as a type the Table accepts. */
type Row = {[K in keyof QuestionStat]: QuestionStat[K]};

const marks = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

export function QuestionAnalysisReport({analysis}: {analysis: QuestionAnalysis}) {
  const t = useTranslations('control');

  if (analysis.sat === 0) {
    return (
      <PageSection title={t('analysis.title')}>
        <Text color="secondary">{t('analysis.noPapers')}</Text>
      </PageSection>
    );
  }

  return (
    <VStack gap={6}>
      <PageSection
        title={t('analysis.distributionTitle')}
        description={t('analysis.distributionHelp')}
      >
        <Grid columns={{minWidth: 320, max: 2}} gap={4}>
          {analysis.auto.max > 0 ? (
            <DistributionCard
              title={t('analysis.autoTitle')}
              distribution={analysis.auto}
              note={null}
            />
          ) : null}
          {analysis.total ? (
            <DistributionCard
              title={t('analysis.totalTitle')}
              distribution={analysis.total}
              note={
                analysis.total.scored === 0
                  ? t('analysis.noneChecked')
                  : t('analysis.checkedPapers', {
                      checked: analysis.total.scored,
                      sat: analysis.sat,
                    })
              }
            />
          ) : null}
        </Grid>
      </PageSection>

      <QuestionTable analysis={analysis} />
    </VStack>
  );
}

function DistributionCard({
  title,
  distribution,
  note,
}: {
  title: string;
  distribution: ScoreDistribution;
  note: string | null;
}) {
  const t = useTranslations('control');
  const bars = distribution.bands.map((band, index) => ({
    key: String(index),
    label: `${marks(band.from)}–${marks(band.to)}`,
    value: band.count,
  }));

  return (
    <Card padding={5}>
      <VStack gap={3}>
        <Heading level={3}>{title}</Heading>
        {distribution.average !== null ? (
          <Text color="secondary">
            {t('analysis.average', {
              score: marks(distribution.average),
              max: marks(distribution.max),
              count: distribution.scored,
            })}
          </Text>
        ) : null}
        {note ? (
          <Text type="supporting" color="secondary">
            {note}
          </Text>
        ) : null}
        {distribution.scored > 0 ? (
          <Columns
            bars={bars}
            max={Math.max(1, ...bars.map((bar) => bar.value))}
            height={160}
            label={t('analysis.chartLabel', {title})}
          />
        ) : null}
      </VStack>
    </Card>
  );
}

function QuestionTable({analysis}: {analysis: QuestionAnalysis}) {
  const t = useTranslations('control');
  const [sort, setSort] = useState<TableSortState>([]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const rows = useMemo(
    () =>
      sortQuestionRows(
        analysis.questions,
        sort[0] ? {key: sort[0].sortKey as QuestionSortKey, direction: sort[0].direction} : null,
      ) as Row[],
    [analysis.questions, sort],
  );

  const sortPlugin = useTableSortable<Row>({sort, onSortChange: setSort});
  const expansion = useTableRowExpansion<Row>({
    expandedKeys: expanded,
    onToggle: (key) =>
      setExpanded((previous) => {
        const next = new Set(previous);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    getRowKey: (row) => row.questionId,
    getRowLabel: (row) => row.label,
    hasRowClickExpansion: true,
    renderExpanded: (row) => <QuestionDetail row={row} />,
  });

  const shown = (answer: ShownAnswer) =>
    answer.kind === 'bool' ? t(answer.value ? 'analysis.true' : 'analysis.false') : answer.text;

  const columns: TableColumn<Row>[] = [
    {
      key: 'label',
      header: t('analysis.col.question'),
      sortable: true,
      width: proportional(0.9, {minWidth: 140}),
      renderCell: (row) => (
        <VStack gap={0}>
          <Text weight="semibold" hasTabularNumbers>
            {row.label}
          </Text>
          <Text type="supporting" color="secondary">
            {row.orGroup !== null && row.type === 'CODE'
              ? `${t(`analysis.type.${row.type}`)} · ${t('analysis.orOption', {n: row.orGroup})}`
              : t(`analysis.type.${row.type}`)}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'body',
      header: t('analysis.col.text'),
      width: proportional(2, {minWidth: 220}),
      // Long bodies stop at two lines; the full text is in the tooltip and
      // in the row's detail.
      renderCell: (row) => <Text maxLines={2}>{row.body}</Text>,
    },
    {
      key: 'marks',
      header: t('analysis.col.marks'),
      width: proportional(0.5, {minWidth: 64}),
      renderCell: (row) => marks(row.marks),
    },
    {
      key: 'attempted',
      header: t('analysis.col.attempted'),
      sortable: true,
      width: proportional(0.8, {minWidth: 110}),
      renderCell: (row) => t('analysis.attemptedOf', {attempted: row.attempted, sat: row.sat}),
    },
    {
      key: 'percentCorrect',
      header: t('analysis.col.correct'),
      sortable: true,
      width: proportional(1, {minWidth: 130}),
      renderCell: (row) =>
        row.percentCorrect === null ? (
          '—'
        ) : (
          <VStack gap={1}>
            <Text weight="medium" hasTabularNumbers>
              {t('analysis.percent', {percent: Math.round(row.percentCorrect)})}
            </Text>
            <ProgressBar
              value={row.percentCorrect}
              max={100}
              variant={correctTone(row.percentCorrect)}
              label={t('analysis.correctLabel', {
                label: row.label,
                percent: Math.round(row.percentCorrect),
              })}
              isLabelHidden
            />
          </VStack>
        ),
    },
    {
      key: 'averageMarks',
      header: t('analysis.col.average'),
      width: proportional(0.9, {minWidth: 120}),
      renderCell: (row) => (
        <VStack gap={0}>
          <Text hasTabularNumbers>
            {row.averageMarks === null
              ? '—'
              : t('outOf', {score: marks(row.averageMarks), max: marks(row.marks)})}
          </Text>
          {row.checked !== null && row.toCheck !== null && row.toCheck > 0 ? (
            <Text type="supporting" color="secondary">
              {t('analysis.checkedOf', {checked: row.checked, total: row.toCheck})}
            </Text>
          ) : null}
        </VStack>
      ),
    },
    {
      key: 'wrongAnswers',
      header: t('analysis.col.wrong'),
      width: proportional(1.6, {minWidth: 180}),
      renderCell: (row) => {
        if (row.correct === null) return '—';
        const top = row.wrongAnswers[0];
        if (!top) {
          return <Text color="secondary">{t('analysis.noWrong')}</Text>;
        }
        return (
          <VStack gap={0}>
            <Text maxLines={2}>{shown(top.answer)}</Text>
            <Text type="supporting" color="secondary">
              {t('analysis.chose', {count: top.count})}
            </Text>
          </VStack>
        );
      },
    },
  ];

  return (
    <PageSection
      title={t('analysis.title')}
      description={t('analysis.help', {count: analysis.sat})}
    >
      <Card padding={2}>
        {/* Seven columns do not fit a narrow screen: they keep their width
            and the table scrolls sideways inside the card. */}
        <VStack className={styles.tableScroll}>
          <Table<Row>
            data={rows}
            columns={columns}
            idKey="questionId"
            density="compact"
            dividers="rows"
            verticalAlign="top"
            hasHover
            plugins={{sort: sortPlugin, expansion}}
          />
        </VStack>
      </Card>
    </PageSection>
  );
}

/** A row, opened: the question, its answer, and what was given instead. */
function QuestionDetail({row}: {row: Row}) {
  const t = useTranslations('control');
  const shown = (answer: ShownAnswer) =>
    answer.kind === 'bool' ? t(answer.value ? 'analysis.true' : 'analysis.false') : answer.text;
  const isManual = row.correct === null;

  return (
    <VStack gap={3}>
      <Text>{row.body}</Text>
      <MetadataList>
        {row.correctAnswers.length > 0 ? (
          <MetadataListItem label={t('analysis.correctAnswer')}>
            <VStack gap={1}>
              {row.correctAnswers.map((answer, index) => (
                <Text key={index}>{shown(answer)}</Text>
              ))}
            </VStack>
          </MetadataListItem>
        ) : null}
        {!isManual ? (
          <MetadataListItem label={t('analysis.gotRight')}>
            {t('analysis.correctOf', {correct: row.correct ?? 0, sat: row.sat})}
          </MetadataListItem>
        ) : null}
        {!isManual && row.wrongAnswers.length > 0 ? (
          <MetadataListItem label={t('analysis.wrongAnswers')}>
            <VStack gap={1}>
              {row.wrongAnswers.map((wrong, index) => (
                <Text key={index}>
                  {shown(wrong.answer)}{' '}
                  <Text type="supporting" color="secondary">
                    · {t('analysis.chose', {count: wrong.count})}
                  </Text>
                </Text>
              ))}
            </VStack>
          </MetadataListItem>
        ) : null}
        {isManual ? (
          <MetadataListItem label={t('analysis.checkedLabel')}>
            {t('analysis.checkedOf', {checked: row.checked ?? 0, total: row.toCheck ?? 0})}
          </MetadataListItem>
        ) : null}
      </MetadataList>
      {isManual ? (
        <Text type="supporting" color="secondary">
          {t('analysis.manualNote')}
        </Text>
      ) : row.type === 'FIB' && row.wrongAnswers.length > 0 ? (
        <Text type="supporting" color="secondary">
          {t('analysis.fibNote')}
        </Text>
      ) : null}
    </VStack>
  );
}
