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
import {Activity, FileText, UserCheck, Users} from 'lucide-react';
import styles from './Analytics.module.css';
import {Columns, Ring} from './Chart';

/**
 * Batch analytics (spec §14.3).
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

/** A KPI tile: icon, label, number. */
function Kpi({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
}) {
  return (
    <div className={styles.tintTile}>
      <span className={styles.tintIcon}>{icon}</span>
      <Stack gap={0}>
        <span className={styles.kpiLabel}>{label}</span>
        <span className={styles.kpiValue}>{value}</span>
      </Stack>
    </div>
  );
}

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
    <Card padding={0}>
      <div className={styles.cardBand}>
        <Heading level={3}>{title}</Heading>
      </div>
      <Stack gap={0} padding={4}>
        {students.length === 0 ? (
          <Text color="secondary">{empty}</Text>
        ) : (
          students.map((student, index) => (
            <div key={student.userId} className={styles.rankRow}>
              <span className={styles.rankNo}>{index + 1}</span>
              <Link className={styles.rankName} href={`/f/students/${student.userId}`}>
                {student.fullName}
              </Link>
              <span className={styles.strong}>{student.average}</span>
            </div>
          ))
        )}
      </Stack>
    </Card>
  );
}

export function BatchAnalyticsScreen({view}: {view: BatchAnalyticsView}) {
  const t = useTranslations('batchAnalytics');
  const router = useRouter();

  return (
    <Stack gap={5} className={styles.page}>
      <HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
        <Stack gap={0}>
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
          <Card padding={5}>
            <div className={styles.batchHero}>
              <Stack gap={2}>
                <span className={`${styles.kpiLabel}`}>{t('eyebrow')}</span>
                <span className={styles.batchHeroTitle}>{view.batchName}</span>
                <Text color="secondary">{t('heroNote')}</Text>
              </Stack>
              <div className={styles.heroRing}>
                <Ring
                  value={Math.round((view.averageValue ?? 0) * 100)}
                  size={128}
                  label={`${t('batchAverage')}: ${view.average ?? '—'}`}
                />
                <span className={styles.heroRingValue}>{view.average ?? '—'}</span>
              </div>
            </div>
          </Card>

          <div className={styles.grid4}>
            <Kpi icon={<Users size={20} aria-hidden="true" />} label={t('kpiStudents')} value={view.students} />
            <Kpi icon={<UserCheck size={20} aria-hidden="true" />} label={t('kpiScored')} value={view.sat} />
            <Kpi icon={<Activity size={20} aria-hidden="true" />} label={t('kpiInactive')} value={view.inactive.length} />
            <Kpi icon={<FileText size={20} aria-hidden="true" />} label={t('kpiPapers')} value={view.papers.length} />
          </div>

          <Card padding={5}>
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
                  height={180}
                  label={t('distribution')}
                />
              )}
            </Stack>
          </Card>

          <div className={styles.grid3}>
            <Ranked title={t('top')} students={view.top} empty={t('noScores')} />
            <Ranked title={t('bottom')} students={view.bottom} empty={t('noScores')} />

            <Card padding={0}>
              <div className={styles.cardBand}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Heading level={3}>{t('inactive')}</Heading>
                  {view.inactive.length > 0 ? (
                    <Badge variant="neutral" label={`${view.inactive.length}`} />
                  ) : null}
                </HStack>
              </div>
              <Stack gap={0} padding={4}>
                {view.inactive.length === 0 ? (
                  <Text color="secondary">{t('allActive')}</Text>
                ) : (
                  view.inactive.slice(0, 10).map((student) => (
                    <div key={student.userId} className={styles.rankRow}>
                                            <Link className={styles.rankName} href={`/f/students/${student.userId}`}>
                        {student.fullName}
                      </Link>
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
                <Button
                  as={Link}
                  href={`/api/analytics/batch/${view.selectedId}/export.xlsx`}
                  size="sm"
                  variant="secondary"
                  label={t('export')}
                />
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
                      {view.papers.map((paper) => {
                        return (
                          <tr key={paper.paperId}>
                            <td className={styles.strong}>{paper.title}</td>
                            <td>
                              <Badge variant="neutral" label={t(`kind.${paper.kindKey}`)} />
                            </td>
                            <td>{paper.sat}</td>
                            <td>
                              <div className={styles.avgCell}>
                                <span className={styles.strong}>
                                  {paper.average} / {paper.totalMarks}
                                </span>
                                <span className={styles.avgTrack}>
                                  <span
                                    className={styles.avgFill}
                                    style={{width: `${Math.round((paper.fraction ?? 0) * 100)}%`}}
                                  />
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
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
