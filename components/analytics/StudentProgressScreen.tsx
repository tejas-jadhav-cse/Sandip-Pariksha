import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './Analytics.module.css';
import {BarRow, Columns} from './Chart';
import type {StudentProgressView} from './types';

/**
 * My progress — design/StudentProgress.dc.html, and ProgressMobile.dc.html
 * on a phone.
 *
 * Four tiles, then the two charts a student can act on: how their mocks are
 * moving, and which question type is costing them marks. The chapter table is
 * last because it is the one that takes reading — accuracy against what the
 * chapter is worth in the board paper, which is what decides where to spend
 * an evening.
 */

export async function StudentProgressScreen({view}: {view: StudentProgressView}) {
  const t = await getTranslations('progress');

  const kpis: {
    key: string;
    label: string;
    value: string;
    unit: string;
    note: string;
    tone?: 'good' | 'warn' | 'bad';
  }[] = [
    {
      key: 'readiness',
      label: t('readiness'),
      value: `${view.readiness}`,
      unit: ' / 100',
      note:
        view.readinessDelta === null ? t('noComparison') : t('delta', {delta: view.readinessDelta}),
      tone: view.readinessDelta === null ? undefined : view.readinessDelta >= 0 ? 'good' : 'bad',
    },
    {
      key: 'mock',
      label: t('avgMock'),
      value: view.mockAverage ?? '—',
      unit: view.mockAverage ? ` / ${view.totalMarks}` : '',
      note: t('lastThree'),
    },
    {
      key: 'tests',
      label: t('testsTaken'),
      value: `${view.testsTaken}`,
      unit: '',
      note: t('testsSplit', {mocks: view.fullMocks, practice: view.practiceTests}),
    },
    {
      key: 'live',
      label: t('liveAttended'),
      value: `${view.liveAttended}`,
      unit: view.liveAllowed > 0 ? ` ${t('ofN', {n: view.liveAllowed})}` : '',
      note: view.integrityFlags === 0 ? t('noFlags') : t('someFlags', {count: view.integrityFlags}),
      tone: view.integrityFlags === 0 ? 'good' : 'warn',
    },
  ];

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">
          {t('subtitle', {stream: view.streamName, year: view.yearLabel})}
        </Text>
      </Stack>

      <div className={styles.grid4}>
        {kpis.map((kpi) => (
          <Card key={kpi.key} padding={4}>
            <Stack gap={1}>
              <span className={styles.kpiLabel}>{kpi.label}</span>
              <span className={styles.kpiValue}>
                {kpi.value}
                {kpi.unit ? <span className={styles.kpiUnit}>{kpi.unit}</span> : null}
              </span>
              <span className={toneClass(kpi.tone)}>{kpi.note}</span>
            </Stack>
          </Card>
        ))}
      </div>

      <div className={styles.grid2}>
        <Card padding={5}>
          <Stack gap={4}>
            <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={2}>{t('mockScores')}</Heading>
              <Text type="supporting" color="secondary">
                {t('outOf', {total: view.totalMarks})}
              </Text>
            </HStack>
            {view.mocks.length === 0 ? (
              <Text color="secondary">{t('noMocks')}</Text>
            ) : (
              <Columns
                bars={view.mocks.map((mock, index) => ({
                  ...mock,
                  highlight: index === view.mocks.length - 1,
                }))}
                max={view.totalMarks}
                label={t('mockScores')}
              />
            )}
          </Stack>
        </Card>

        <Card padding={5}>
          <Stack gap={3}>
            <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={2}>{t('byType')}</Heading>
              <Text type="supporting" color="secondary">
                {t('allTests')}
              </Text>
            </HStack>
            {view.types.map((type) => (
              <BarRow
                key={type.label}
                label={t(`type.${type.label}`)}
                value={type.accuracy ?? 0}
                band={type.band}
                trailing={type.accuracy === null ? '—' : `${Math.round(type.accuracy * 100)}%`}
              />
            ))}
            {view.weakestType ? (
              <Text type="supporting" color="secondary">
                {t(`weakest.${view.weakestType}`)}
              </Text>
            ) : null}
          </Stack>
        </Card>
      </div>

      <div className={styles.grid2}>
        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('chapterMastery')}</Heading>
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{t('col.chapter')}</th>
                    <th>{t('col.weight')}</th>
                    <th>{t('col.accuracy')}</th>
                    <th>{t('col.priority')}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.chapters.map((chapter) => (
                    <tr key={chapter.code}>
                      <td>{chapter.name}</td>
                      <td className={styles.muted}>{t('marks', {marks: chapter.boardMarks})}</td>
                      <td className={styles.strong}>
                        {chapter.accuracy === null ? '—' : `${Math.round(chapter.accuracy * 100)}%`}
                      </td>
                      <td>
                        <Badge
                          variant={
                            chapter.priority === 'HIGH'
                              ? 'error'
                              : chapter.priority === 'MEDIUM'
                                ? 'warning'
                                : 'success'
                          }
                          label={t(`priority.${chapter.priority}`)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Stack>
        </Card>

        <Card padding={5}>
          <Stack gap={3}>
            <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={2}>{t('mistakes')}</Heading>
              {view.mistakes > 0 ? (
                <Button
                  as={Link}
                  href="/s/bookmarks"
                  size="sm"
                  variant="primary"
                  label={t('reattempt', {count: view.mistakes})}
                />
              ) : null}
            </HStack>
            <Text color="secondary">
              {view.mistakes === 0 ? t('noMistakes') : t('mistakesBody', {count: view.mistakes})}
            </Text>
            {view.recentMistakes.map((mistake) => (
              <div key={mistake.questionId} className={styles.note}>
                <Stack gap={1}>
                  <HStack gap={2} wrap="wrap">
                    <Text type="supporting" weight="semibold">
                      {mistake.label}
                    </Text>
                    <Text type="supporting" color="secondary">
                      {mistake.where}
                    </Text>
                  </HStack>
                  <Text>{mistake.body}</Text>
                </Stack>
              </div>
            ))}
          </Stack>
        </Card>
      </div>
    </Stack>
  );
}

function toneClass(tone?: 'good' | 'warn' | 'bad'): string | undefined {
  if (tone === 'good') return styles.good;
  if (tone === 'warn') return styles.warn;
  if (tone === 'bad') return styles.bad;
  return styles.muted;
}
