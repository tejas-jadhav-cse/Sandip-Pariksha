'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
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
import {PageSection} from '@/components/layout/PageFrame';

/**
 * Live-exam attendance for the batch (spec §14.3): each started live exam it
 * was invited to, who came and who did not, and the Q1–Q6 average. Each
 * title opens that exam's results in its control room, where the per-question
 * report lives.
 *
 * Neutral like the rest of the page (D-131): the only badge is a grey one
 * for an exam still running.
 */

export interface LiveAttendanceView {
  id: string;
  title: string;
  state: string;
  date: string;
  allowed: number;
  present: number;
  absent: number;
  /** Formatted mean Q1–Q6 marks, or "—". */
  average: string;
  autoMarks: number;
  /** 0–1, for the bar; null before any paper is scored. */
  fraction: number | null;
  href: string;
}

export function BatchLiveAttendance({
  exams,
  hasMore,
}: {
  exams: LiveAttendanceView[];
  hasMore: boolean;
}) {
  const t = useTranslations('batchAnalytics.live');

  return (
    <PageSection
      title={t('title')}
      description={t('note')}
      actions={
        hasMore ? (
          <AstryxLink href="/f/live" color="primary" weight="medium">
            {t('all')}
          </AstryxLink>
        ) : null
      }
    >
      <Card padding={exams.length === 0 ? 5 : 2}>
        {exams.length === 0 ? (
          <Text color="secondary">{t('none')}</Text>
        ) : (
          <Table density="compact" dividers="rows" hasHover>
            <TableHeader>
              <TableRow>
                <TableHeaderCell>{t('col.exam')}</TableHeaderCell>
                <TableHeaderCell>{t('col.date')}</TableHeaderCell>
                <TableHeaderCell>{t('col.present')}</TableHeaderCell>
                <TableHeaderCell>{t('col.absent')}</TableHeaderCell>
                <TableHeaderCell>{t('col.average')}</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {exams.map((exam) => (
                <TableRow key={exam.id}>
                  <TableCell>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <AstryxLink href={exam.href} color="primary" weight="medium">
                        {exam.title}
                      </AstryxLink>
                      {exam.state === 'LIVE' || exam.state === 'PAUSED' ? (
                        <Badge variant="neutral" label={t(`state.${exam.state}`)} />
                      ) : null}
                    </HStack>
                  </TableCell>
                  <TableCell>
                    <Text color="secondary">{exam.date}</Text>
                  </TableCell>
                  <TableCell>
                    <Text weight="medium">
                      {exam.present} / {exam.allowed}
                    </Text>
                  </TableCell>
                  <TableCell>{exam.absent}</TableCell>
                  <TableCell>
                    <VStack gap={1}>
                      <Text weight="medium">
                        {exam.average} / {exam.autoMarks}
                      </Text>
                      <ProgressBar
                        value={Math.round((exam.fraction ?? 0) * 100)}
                        max={100}
                        label={`${exam.title}: ${exam.average} / ${exam.autoMarks}`}
                        isLabelHidden
                      />
                    </VStack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </PageSection>
  );
}
