'use client';

import {useMemo, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Card} from '@astryxdesign/core/Card';
import {HStack} from '@astryxdesign/core/Stack';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {
  Table,
  pixel,
  proportional,
  useTableSortable,
  useTableStickyColumns,
  type TableColumn,
  type TableSortState,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import {PageSection} from '@/components/layout/PageFrame';
import {
  type CellAccuracy,
  type ChapterMatrix,
  type ColumnAverage,
  type HeatStep,
  HEAT_STEPS,
  heatStep,
  percentOf,
  sortMatrixRows,
} from '@/lib/analytics/batch-matrix';
import styles from './Analytics.module.css';
import {HeatCell} from './HeatCells';

/**
 * The chapter × student heat-map of Batch analytics (spec §14.3).
 *
 * One row per student and a column per chapter, each cell the student's
 * accuracy in that chapter as their own profile reports it; an Overall
 * column; and the batch average of every column pinned as the first row,
 * where a teacher looking for the class's weakest chapter reads first.
 *
 * Neutral (D-131): one accent colour at five strengths. Every cell is a
 * focusable button with its percentage printed in it and a tooltip that
 * names the student, the chapter and the answers behind the number. On a
 * phone the table scrolls sideways inside its card with the names pinned.
 */

const STEP_CLASS: Record<HeatStep, string | undefined> = {
  none: styles.heatStepNone,
  0: styles.heatStep0,
  1: styles.heatStep1,
  2: styles.heatStep2,
  3: styles.heatStep3,
  4: styles.heatStep4,
};

/** The names stay in view while the chapters scroll sideways. */
const STICKY = {startKeys: ['name']};

const AVERAGE_ID = 'batch-average';

interface Cell {
  text: string;
  title: string;
  step: HeatStep;
}

interface HeatRow extends Record<string, unknown> {
  id: string;
  isAverage: boolean;
  fullName: string;
  prn: string;
  overall: CellAccuracy;
  cells: Cell[];
  total: Cell;
}

export function BatchChapterMatrix({
  matrix,
  hasStudents,
}: {
  matrix: ChapterMatrix | null;
  /** An empty batch has nobody to show, whatever its course holds. */
  hasStudents: boolean;
}) {
  const t = useTranslations('batchAnalytics.heat');
  const [sort, setSort] = useState<TableSortState>([{sortKey: 'name', direction: 'ascending'}]);

  // Every cell's words, worked out once per batch rather than on each sort.
  const prepared = useMemo(() => {
    if (!matrix) return null;
    const labels = matrix.chapters.map((chapter) =>
      t('chapterLabel', {number: chapter.number, name: chapter.name}),
    );
    const overallLabel = t('overall');

    const studentCell = (name: string, chapter: string, value: CellAccuracy): Cell => ({
      text: value.accuracy === null ? '—' : `${percentOf(value.accuracy)}%`,
      title:
        value.accuracy === null
          ? t('cellNone', {name, chapter})
          : t('cell', {
              name,
              chapter,
              percent: percentOf(value.accuracy),
              correct: value.correct,
              attempts: value.attempts,
            }),
      step: heatStep(value.accuracy),
    });

    const averageCell = (chapter: string, value: ColumnAverage): Cell => ({
      text: value.accuracy === null ? '—' : `${percentOf(value.accuracy)}%`,
      title:
        value.accuracy === null
          ? t('averageNone', {chapter})
          : t('averageCell', {chapter, percent: percentOf(value.accuracy), tried: value.tried}),
      step: heatStep(value.accuracy),
    });

    const students: HeatRow[] = matrix.rows.map((row) => ({
      id: row.userId,
      isAverage: false,
      fullName: row.fullName,
      prn: row.prn,
      overall: row.overall,
      cells: row.cells.map((cell, index) => studentCell(row.fullName, labels[index]!, cell)),
      total: studentCell(row.fullName, overallLabel, row.overall),
    }));

    const average: HeatRow = {
      id: AVERAGE_ID,
      isAverage: true,
      fullName: t('average'),
      prn: '',
      overall: {accuracy: matrix.overallAverage.accuracy, correct: 0, attempts: 0},
      cells: matrix.averages.map((value, index) => averageCell(labels[index]!, value)),
      total: averageCell(overallLabel, matrix.overallAverage),
    };

    return {labels, students, average};
  }, [matrix, t]);

  const rows = useMemo(() => {
    if (!prepared) return [];
    const first = sort[0];
    const key = first?.sortKey === 'overall' ? 'overall' : 'name';
    return [
      prepared.average,
      ...sortMatrixRows(prepared.students, key, first?.direction ?? 'ascending'),
    ];
  }, [prepared, sort]);

  const sortPlugin = useTableSortable<HeatRow>({
    sort,
    onSortChange: setSort,
    allowUnsortedState: false,
  });
  const stickyPlugin = useTableStickyColumns<HeatRow>(STICKY);

  const columns = useMemo((): TableColumn<HeatRow>[] => {
    if (!matrix || !prepared) return [];
    return [
      {
        key: 'name',
        header: t('student'),
        sortable: true,
        width: proportional(1, {minWidth: 180}),
        renderCell: (row) =>
          row.isAverage ? (
            <Text weight="semibold">{row.fullName}</Text>
          ) : (
            <AstryxLink href={`/f/students/${row.id}`} color="primary" weight="medium">
              {row.fullName}
            </AstryxLink>
          ),
      },
      ...matrix.chapters.map((chapter, index): TableColumn<HeatRow> => ({
        key: `chapter-${chapter.code}`,
        // The number in the header, the name a hover or a focus away.
        header: (
          <Tooltip content={prepared.labels[index]}>
            {t('chapterShort', {number: chapter.number})}
          </Tooltip>
        ),
        width: pixel(84),
        align: 'center',
        renderCell: (row) => {
          const cell = row.cells[index]!;
          return (
            <HeatCell title={cell.title} className={cellClass(cell.step, row.isAverage)}>
              {cell.text}
            </HeatCell>
          );
        },
      })),
      {
        key: 'overall',
        header: t('overall'),
        sortable: true,
        width: pixel(96),
        align: 'center',
        renderCell: (row) => (
          <HeatCell title={row.total.title} className={cellClass(row.total.step, true)}>
            {row.total.text}
          </HeatCell>
        ),
      },
    ];
  }, [matrix, prepared, t]);

  return (
    <PageSection
      title={t('title')}
      description={t('note')}
      actions={matrix?.anyTried ? <Legend /> : null}
    >
      <Card padding={!matrix || !matrix.anyTried ? 5 : 2}>
        {!hasStudents ? (
          <Text color="secondary">{t('noneTried')}</Text>
        ) : !matrix ? (
          <Text color="secondary">{t('noChapters')}</Text>
        ) : !matrix.anyTried ? (
          <Text color="secondary">{t('noneTried')}</Text>
        ) : (
          <Table<HeatRow>
            data={rows}
            columns={columns}
            idKey="id"
            density="compact"
            dividers="rows"
            hasHover
            plugins={{sort: sortPlugin, sticky: stickyPlugin}}
          />
        )}
      </Card>
    </PageSection>
  );
}

function cellClass(step: HeatStep, strong: boolean): string {
  return [styles.matrixCell, STEP_CLASS[step], strong ? styles.matrixCellStrong : null]
    .filter(Boolean)
    .join(' ');
}

/** What the strengths mean, with "not tried" set apart from 0%. */
function Legend() {
  const t = useTranslations('batchAnalytics.heat');
  const swatch = (step: HeatStep) => (
    <i className={`${styles.heatSwatch} ${STEP_CLASS[step]}`} aria-hidden="true" />
  );
  return (
    <HStack gap={3} wrap="wrap" vAlign="center">
      <HStack as="span" gap={1} vAlign="center">
        {swatch('none')}
        <Text type="supporting" color="secondary">
          {t('notTried')}
        </Text>
      </HStack>
      {HEAT_STEPS.map((step) => (
        <HStack key={step} as="span" gap={1} vAlign="center">
          {swatch(step)}
          <Text type="supporting" color="secondary">
            {step === 4 ? '80–100%' : `${step * 20}–${step * 20 + 19}%`}
          </Text>
        </HStack>
      ))}
    </HStack>
  );
}
