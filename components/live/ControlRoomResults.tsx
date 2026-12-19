'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {PageSection} from '@/components/layout/PageFrame';
import type {QuestionAnalysis} from '@/lib/live/question-analysis';
import styles from './Live.module.css';

/**
 * What a live exam produced, in the control room once it has ended
 * (spec §12.3: "After end: results table, absentee list, integrity report,
 * export"). The exports carry the same lists; this is so a teacher can read
 * them without opening a file. The question analysis is its own component
 * (QuestionAnalysis.tsx), below these, at the page's full width.
 */

export interface ControlRoomReport {
  results: {
    userId: string;
    name: string;
    prn: string;
    division: string;
    status: string;
    scoreAuto: number | null;
    scoreTotal: number | null;
    manualPending: boolean;
    submitReason: string | null;
    warnings: number;
  }[];
  absentees: {userId: string; name: string; prn: string; division: string}[];
  integrity: {byType: {type: string; count: number}[]; students: number; warnings: number};
  /** Per question, and the spread of marks (spec §14.3): QuestionAnalysis.tsx. */
  analysis: QuestionAnalysis;
}

const marks = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

export function ResultsTable({
  examId,
  totalMarks,
  autoMarks,
  report,
}: {
  examId: string;
  totalMarks: number;
  autoMarks: number;
  report: ControlRoomReport;
}) {
  const t = useTranslations('control');
  // A paper with no Q7 or Q8 has nothing for a teacher to mark.
  const hasManual = autoMarks < totalMarks;

  return (
    <VStack gap={6}>
      <VStack id="results">
        <PageSection
          title={t('resultsTitle', {count: report.results.length})}
          description={t('resultsHelp')}
          actions={
            hasManual && report.results.some((row) => row.manualPending) ? (
              <Button
                href="/f/checking?view=paper"
                variant="secondary"
                size="sm"
                label={t('openChecking')}
              />
            ) : null
          }
        >
          <Card padding={2}>
            <VStack className={styles.tableScroll}>
              <Table density="compact" dividers="rows" hasHover>
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>{t('col.student')}</TableHeaderCell>
                    <TableHeaderCell>{t('col.prn')}</TableHeaderCell>
                    <TableHeaderCell>{t('col.auto')}</TableHeaderCell>
                    {hasManual ? <TableHeaderCell>{t('col.manual')}</TableHeaderCell> : null}
                    <TableHeaderCell>{t('col.total')}</TableHeaderCell>
                    <TableHeaderCell>{t('col.warnings')}</TableHeaderCell>
                    <TableHeaderCell>{t('col.submitted')}</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.results.map((row) => (
                    <TableRow key={row.userId}>
                      <TableCell>
                        <Link href={`/f/students/${row.userId}`} weight="semibold">
                          {row.name}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Text type="code">{row.prn}</Text>
                      </TableCell>
                      <TableCell>
                        {row.scoreAuto === null
                          ? '—'
                          : t('outOf', {score: marks(row.scoreAuto), max: marks(autoMarks)})}
                      </TableCell>
                      {hasManual ? (
                        <TableCell>
                          <Badge
                            variant={row.manualPending ? 'yellow' : 'green'}
                            label={row.manualPending ? t('awaitingCheck') : t('checked')}
                          />
                        </TableCell>
                      ) : null}
                      <TableCell>
                        {row.scoreTotal === null || row.manualPending
                          ? '—'
                          : t('outOf', {score: marks(row.scoreTotal), max: marks(totalMarks)})}
                      </TableCell>
                      <TableCell>
                        {row.warnings > 0 ? (
                          <Link href={`/f/flags?exam=${examId}&student=${row.userId}`}>
                            {t('warnings', {count: row.warnings})}
                          </Link>
                        ) : (
                          '0'
                        )}
                      </TableCell>
                      <TableCell>
                        <Text color="secondary">
                          {row.submitReason ? t(`submitReason.${row.submitReason}`) : '—'}
                        </Text>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </VStack>
          </Card>
        </PageSection>
      </VStack>

      <PageSection title={t('absentTitle', {count: report.absentees.length})}>
        {report.absentees.length === 0 ? (
          <Text color="secondary">{t('nobodyAbsent')}</Text>
        ) : (
          <Card padding={2}>
            <List hasDividers density="compact">
              {report.absentees.map((row) => (
                <ListItem
                  key={row.userId}
                  label={
                    <Link href={`/f/students/${row.userId}`} weight="semibold">
                      {row.name}
                    </Link>
                  }
                  endContent={
                    <Text type="supporting" color="secondary">
                      {t('absentMeta', {prn: row.prn, division: row.division})}
                    </Text>
                  }
                />
              ))}
            </List>
          </Card>
        )}
      </PageSection>
    </VStack>
  );
}

/** The integrity report's headline, beside the results. */
export function IntegritySummary({
  examId,
  integrity,
}: {
  examId: string;
  integrity: ControlRoomReport['integrity'];
}) {
  const t = useTranslations('control');

  return (
    <Card padding={5}>
      <VStack gap={3}>
        <Heading level={3} accessibilityLevel={2}>
          {t('integrityTitle')}
        </Heading>
        <Text color="secondary">
          {integrity.byType.length === 0
            ? t('integrityNone')
            : t('integrityLine', {warnings: integrity.warnings, students: integrity.students})}
        </Text>
        {integrity.byType.length > 0 ? (
          <List density="compact" hasDividers>
            {integrity.byType.map((entry) => (
              <ListItem
                key={entry.type}
                label={<Text type="supporting">{t(`eventType.${entry.type}`)}</Text>}
                endContent={
                  <Text type="supporting" weight="semibold">
                    {entry.count}
                  </Text>
                }
              />
            ))}
          </List>
        ) : null}
        <Button
          href={`/f/flags?exam=${examId}`}
          variant="secondary"
          size="sm"
          label={t('reviewFlags')}
        />
      </VStack>
    </Card>
  );
}
