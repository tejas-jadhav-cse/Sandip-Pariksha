'use client';

import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {List, ListItem} from '@astryxdesign/core/List';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Selector} from '@astryxdesign/core/Selector';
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
import {Users} from 'lucide-react';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';
import {Columns, Ring} from './Chart';

/**
 * Batch analytics (spec §14.3), on the Astryx scorecard template (D-137).
 *
 * A class rather than a student: how the marks spread, who is at each end,
 * who has stopped turning up, and what each paper did to everybody.
 *
 * A client component only because the batch picker writes to the URL;
 * everything it shows was computed on the server.
 */

interface RankedStudent {
  userId: string;
  prn: string;
  fullName: string;
  average: string;
}

export interface BatchAnalyticsView {
  batches: {id: string; name: string; students: number}[];
  selectedId: string | null;
  batchName: string | null;
  students: number;
  average: string | null;
  /** 0–1, for the ring; null before anybody has a score. */
  averageValue: number | null;
  sat: number;
  distribution: {key: string; label: string; value: number}[];
  top: RankedStudent[];
  bottom: RankedStudent[];
  inactive: {userId: string; prn: string; fullName: string; lastActive: string}[];
  papers: {
    paperId: string;
    title: string;
    kindKey: string;
    sat: number;
    average: string;
    totalMarks: number;
    fraction: number | null;
  }[];
}

/** Top or bottom ten: a numbered list, each name opening the student. */
function Ranked({
  title,
  students,
  empty,
}: {
  title: string;
  students: RankedStudent[];
  empty: string;
}) {
  return (
    <PageSection title={title} headingLevel={3}>
      <Card padding={students.length === 0 ? 5 : 2}>
        {students.length === 0 ? (
          <Text color="secondary">{empty}</Text>
        ) : (
          <List hasDividers density="compact">
            {students.map((student, index) => (
              <ListItem
                key={student.userId}
                href={`/f/students/${student.userId}`}
                label={student.fullName}
                startContent={<Text color="secondary">{index + 1}</Text>}
                endContent={<Text weight="semibold">{student.average}</Text>}
              />
            ))}
          </List>
        )}
      </Card>
    </PageSection>
  );
}

export function BatchAnalyticsScreen({view}: {view: BatchAnalyticsView}) {
  const t = useTranslations('batchAnalytics');
  const router = useRouter();

  return (
    <PageFrame
      width="wide"
      title={t('title')}
      subtitle={t('subtitle')}
      actions={
        <>
          <Selector
            label={t('batch')}
            isLabelHidden
            value={view.selectedId ?? ''}
            onChange={(value: string) => router.push(`/f/analytics?batch=${value}`)}
            options={view.batches.map((batch) => ({
              value: batch.id,
              label: t('batchOption', {name: batch.name, count: batch.students}),
            }))}
            width={300}
          />
          {view.selectedId ? (
            <Button
              href={`/api/analytics/batch/${view.selectedId}/export.xlsx`}
              variant="secondary"
              label={t('export')}
            />
          ) : null}
        </>
      }
    >
      {!view.selectedId ? (
        <EmptyState
          icon={<Users size={32} aria-hidden="true" />}
          title={t('pickTitle')}
          description={t('pickBody')}
        />
      ) : (
        <>
          {/* --- The counts --------------------------------------------- */}
          <Grid columns={{minWidth: 200, max: 5}} gap={4}>
            <StatTile
              label={t('batchAverage')}
              value={view.average ?? '—'}
              hint={view.batchName}
              media={
                <Ring
                  value={Math.round((view.averageValue ?? 0) * 100)}
                  size={56}
                  label={`${t('batchAverage')}: ${view.average ?? '—'}`}
                />
              }
            />
            <StatTile label={t('kpiStudents')} value={view.students} />
            <StatTile label={t('kpiScored')} value={view.sat} />
            <StatTile label={t('kpiInactive')} value={view.inactive.length} />
            <StatTile label={t('kpiPapers')} value={view.papers.length} />
          </Grid>

          {/* --- How the marks spread ------------------------------------ */}
          <PageSection title={t('distribution')} description={t('distributionNote')}>
            <Card padding={5}>
              {view.sat === 0 ? (
                <Text color="secondary">{t('noScores')}</Text>
              ) : (
                <Columns
                  bars={view.distribution}
                  max={Math.max(1, ...view.distribution.map((bar) => bar.value))}
                  height={180}
                  label={t('distribution')}
                />
              )}
            </Card>
          </PageSection>

          {/* --- Both ends of the class, and who has gone quiet ----------- */}
          <Grid columns={{minWidth: 280, max: 3}} gap={6}>
            <Ranked title={t('top')} students={view.top} empty={t('noScores')} />
            <Ranked title={t('bottom')} students={view.bottom} empty={t('noScores')} />

            <PageSection
              title={t('inactive')}
              headingLevel={3}
              actions={
                view.inactive.length > 0 ? (
                  <Badge variant="neutral" label={`${view.inactive.length}`} />
                ) : null
              }
            >
              <Card padding={view.inactive.length === 0 ? 5 : 2}>
                {view.inactive.length === 0 ? (
                  <Text color="secondary">{t('allActive')}</Text>
                ) : (
                  <List hasDividers density="compact">
                    {view.inactive.slice(0, 10).map((student) => (
                      <ListItem
                        key={student.userId}
                        href={`/f/students/${student.userId}`}
                        label={student.fullName}
                        endContent={<Text color="secondary">{student.lastActive}</Text>}
                      />
                    ))}
                  </List>
                )}
              </Card>
            </PageSection>
          </Grid>

          {/* --- Every paper the batch sat -------------------------------- */}
          <PageSection title={t('papers')}>
            <Card padding={view.papers.length === 0 ? 5 : 2}>
              {view.papers.length === 0 ? (
                <Text color="secondary">{t('noPapers')}</Text>
              ) : (
                <Table density="compact" dividers="rows" hasHover>
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>{t('col.paper')}</TableHeaderCell>
                      <TableHeaderCell>{t('col.type')}</TableHeaderCell>
                      <TableHeaderCell>{t('col.sat')}</TableHeaderCell>
                      <TableHeaderCell>{t('col.average')}</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.papers.map((paper) => (
                      <TableRow key={paper.paperId}>
                        <TableCell>
                          <Text weight="medium">{paper.title}</Text>
                        </TableCell>
                        <TableCell>
                          <Badge variant="neutral" label={t(`kind.${paper.kindKey}`)} />
                        </TableCell>
                        <TableCell>{paper.sat}</TableCell>
                        <TableCell>
                          <VStack gap={1}>
                            <Text weight="medium">
                              {paper.average} / {paper.totalMarks}
                            </Text>
                            <ProgressBar
                              value={Math.round((paper.fraction ?? 0) * 100)}
                              max={100}
                              label={`${paper.title}: ${paper.average} / ${paper.totalMarks}`}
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
        </>
      )}
    </PageFrame>
  );
}
