'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Users} from 'lucide-react';
import styles from './Analytics.module.css';
import {Columns} from './Chart';

/**
 * Batch analytics (spec §14.3).
 *
 * A class rather than a student: how the marks spread, who is at each end,
 * who has stopped turning up, and what each paper did to everybody.
 *
 * A client component only because the batch picker writes to the URL;
 * everything it shows was computed on the server.
 */

export interface BatchAnalyticsView {
  batches: {id: string; name: string; students: number}[];
  selectedId: string | null;
  batchName: string | null;
  average: string | null;
  sat: number;
  distribution: {key: string; label: string; value: number}[];
  top: {userId: string; prn: string; fullName: string; average: string}[];
  bottom: {userId: string; prn: string; fullName: string; average: string}[];
  inactive: {userId: string; prn: string; fullName: string; lastActive: string}[];
  papers: {
    paperId: string;
    title: string;
    kindKey: string;
    sat: number;
    average: string;
    totalMarks: number;
  }[];
}

export function BatchAnalyticsScreen({view}: {view: BatchAnalyticsView}) {
  const t = useTranslations('batchAnalytics');
  const router = useRouter();

  return (
    <Stack gap={5} className={styles.page}>
      <HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
        <Stack gap={1}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('subtitle')}</Text>
        </Stack>
        <Selector
          label={t('batch')}
          value={view.selectedId ?? ''}
          onChange={(value: string) => router.push(`/f/analytics?batch=${value}`)}
          options={view.batches.map((batch) => ({
            value: batch.id,
            label: t('batchOption', {name: batch.name, count: batch.students}),
          }))}
          width={320}
        />
      </HStack>

      {!view.selectedId ? (
        <EmptyState
          icon={<Users size={32} aria-hidden="true" />}
          title={t('pickTitle')}
          description={t('pickBody')}
        />
      ) : (
        <>
          <div className={styles.grid3}>
            <Card padding={5} className={styles.wide}>
              <Stack gap={3}>
                <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                  <Heading level={2}>{t('distribution')}</Heading>
                  <Text type="supporting" color="secondary">
                    {t('distributionNote')}
                  </Text>
                </HStack>
                {view.sat === 0 ? (
                  <Text color="secondary">{t('noScores')}</Text>
                ) : (
                  <Columns
                    bars={view.distribution}
                    max={Math.max(1, ...view.distribution.map((bar) => bar.value))}
                    height={160}
                    label={t('distribution')}
                  />
                )}
              </Stack>
            </Card>

            <Card padding={5}>
              <Stack gap={1}>
                <span className={styles.kpiLabel}>{t('batchAverage')}</span>
                <span className={styles.kpiValue}>{view.average ?? '—'}</span>
                <Text type="supporting" color="secondary">
                  {t('satCount', {count: view.sat})}
                </Text>
              </Stack>
            </Card>
          </div>

          <div className={styles.grid3}>
            <Card padding={5}>
              <Stack gap={2}>
                <Heading level={2}>{t('top')}</Heading>
                {view.top.length === 0 ? (
                  <Text color="secondary">{t('noScores')}</Text>
                ) : (
                  view.top.map((student) => (
                    <div key={student.userId} className={styles.listRow}>
                      <Link href={`/f/students/${student.userId}`}>{student.fullName}</Link>
                      <span className={styles.strong}>{student.average}</span>
                    </div>
                  ))
                )}
              </Stack>
            </Card>

            <Card padding={5}>
              <Stack gap={2}>
                <Heading level={2}>{t('bottom')}</Heading>
                {view.bottom.length === 0 ? (
                  <Text color="secondary">{t('noScores')}</Text>
                ) : (
                  view.bottom.map((student) => (
                    <div key={student.userId} className={styles.listRow}>
                      <Link href={`/f/students/${student.userId}`}>{student.fullName}</Link>
                      <span className={styles.strong}>{student.average}</span>
                    </div>
                  ))
                )}
              </Stack>
            </Card>

            <Card padding={5}>
              <Stack gap={2}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Heading level={2}>{t('inactive')}</Heading>
                  {view.inactive.length > 0 ? (
                    <Badge variant="warning" label={`${view.inactive.length}`} />
                  ) : null}
                </HStack>
                {view.inactive.length === 0 ? (
                  <Text color="secondary">{t('allActive')}</Text>
                ) : (
                  view.inactive.slice(0, 10).map((student) => (
                    <div key={student.userId} className={styles.listRow}>
                      <Link href={`/f/students/${student.userId}`}>{student.fullName}</Link>
                      <span className={styles.muted}>{student.lastActive}</span>
                    </div>
                  ))
                )}
              </Stack>
            </Card>
          </div>

          <Card padding={5}>
            <Stack gap={3}>
              <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                <Heading level={2}>{t('papers')}</Heading>
                {view.selectedId ? (
                  <Button
                    as={Link}
                    href={`/api/analytics/batch/${view.selectedId}/export.xlsx`}
                    size="sm"
                    variant="secondary"
                    label={t('export')}
                  />
                ) : null}
              </HStack>
              {view.papers.length === 0 ? (
                <Text color="secondary">{t('noPapers')}</Text>
              ) : (
                <div className={styles.tableScroll}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>{t('col.paper')}</th>
                        <th>{t('col.type')}</th>
                        <th>{t('col.sat')}</th>
                        <th>{t('col.average')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.papers.map((paper) => (
                        <tr key={paper.paperId}>
                          <td className={styles.strong}>{paper.title}</td>
                          <td className={styles.muted}>{t(`kind.${paper.kindKey}`)}</td>
                          <td>{paper.sat}</td>
                          <td className={styles.strong}>
                            {paper.average} / {paper.totalMarks}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Stack>
          </Card>
        </>
      )}
    </Stack>
  );
}
