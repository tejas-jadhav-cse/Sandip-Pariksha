import {getFormatter, getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Link} from '@astryxdesign/core/Link';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VisuallyHidden} from '@astryxdesign/core/VisuallyHidden';
import {FileChartColumn} from 'lucide-react';
import {PageFrame} from '@/components/layout/PageFrame';
import type {ReportRow} from '@/lib/live/reports';
import styles from './Live.module.css';

/**
 * Exam reports (D-173): one row for each live exam that has ended. A ready
 * one opens or downloads; one whose Q7/Q8 answers are not all marked says how
 * many papers are waiting and links to the checking.
 */
export async function ReportsScreen({rows}: {rows: ReportRow[]}) {
  const t = await getTranslations('reports');

  return (
    <PageFrame title={t('title')} subtitle={t('subtitle')} width="wide">
      {rows.length === 0 ? (
        <EmptyState
          icon={<FileChartColumn size={32} aria-hidden="true" />}
          headingLevel={2}
          title={t('emptyTitle')}
          description={t('emptyBody')}
        />
      ) : (
        <Card padding={2}>
          <ReportsTable rows={rows} />
        </Card>
      )}
    </PageFrame>
  );
}

/** The table itself, shared with the dashboard. */
export async function ReportsTable({rows}: {rows: readonly ReportRow[]}) {
  const t = await getTranslations('reports');
  const format = await getFormatter();
  const marks = (value: number) => String(Math.round(value * 10) / 10);

  return (
    <VStack className={styles.tableScroll}>
      <Table density="compact" dividers="rows" hasHover>
        <TableHeader>
          <TableRow>
            <TableHeaderCell>{t('col.exam')}</TableHeaderCell>
            <TableHeaderCell>{t('col.average')}</TableHeaderCell>
            <TableHeaderCell>{t('col.state')}</TableHeaderCell>
            <TableHeaderCell>
              <VisuallyHidden>{t('col.actions')}</VisuallyHidden>
            </TableHeaderCell>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>
                <VStack gap={0}>
                  <Link href={`/f/live/${row.id}#results`} weight="semibold">
                    {row.title}
                  </Link>
                  <Text type="supporting" color="secondary">
                    {t('meta', {
                      course: row.courseName,
                      batches: row.batches.join(', ') || '—',
                      date: row.endedAt
                        ? format.dateTime(row.endedAt, {
                            dateStyle: 'medium',
                            timeZone: 'Asia/Kolkata',
                          })
                        : '—',
                    })}
                  </Text>
                </VStack>
              </TableCell>
              <TableCell>
                <Text hasTabularNumbers>
                  {row.average === null
                    ? '—'
                    : t('outOf', {score: marks(row.average), max: marks(row.totalMarks)})}
                </Text>
              </TableCell>
              <TableCell>
                <Badge
                  variant={
                    row.state === 'ready'
                      ? 'green'
                      : row.state === 'checking'
                        ? 'yellow'
                        : 'neutral'
                  }
                  label={t(`state.${row.state}`, {count: row.waiting})}
                />
              </TableCell>
              <TableCell>
                <HStack gap={2} hAlign="end" vAlign="center">
                  {row.state === 'ready' ? (
                    <>
                      <Button
                        href={`/api/live/${row.id}/export.pdf?view=1`}
                        target="_blank"
                        variant="ghost"
                        size="sm"
                        label={t('open')}
                      />
                      <Button
                        href={`/api/live/${row.id}/export.pdf`}
                        variant="secondary"
                        size="sm"
                        label={t('download')}
                      />
                    </>
                  ) : row.state === 'checking' ? (
                    <Button
                      href="/f/checking?view=paper"
                      variant="secondary"
                      size="sm"
                      label={t('check')}
                    />
                  ) : null}
                </HStack>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </VStack>
  );
}
