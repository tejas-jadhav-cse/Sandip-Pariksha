import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {ChartLine, Flame, Trophy} from 'lucide-react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {accuracyBand} from '@/lib/analytics/readiness';
import {ActivityMap} from './ActivityMap';
import {BarRow} from './Chart';
import {TrendChart} from './TrendChart';
import styles from './Progress.module.css';
import type {StudentProgressView} from './types';

/**
 * My progress (v2 §6), top to bottom: activity, score trend, chapter
 * strength, question types, weak concepts, estimated board score.
 *
 * Rows and bars that lead somewhere are links: a chapter row opens practice
 * for that chapter, a type bar practice for that type, "Practise these" a
 * session on the weak concepts.
 */

const BAND_VARIANT = {none: 'neutral', low: 'error', mid: 'warning', high: 'success'} as const;

export async function StudentProgressScreen({view}: {view: StudentProgressView}) {
  const t = await getTranslations('progress');
  const percent = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`);

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('subtitle')}</Text>
      </Stack>

      {/* 1. Activity ---------------------------------------------------- */}
      <Card padding={5}>
        <Stack gap={3}>
          <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
            <Heading level={2}>{t('activity')}</Heading>
            <HStack gap={4} vAlign="center" wrap="wrap">
              <HStack gap={1} vAlign="center">
                <Flame size={16} aria-hidden="true" />
                <Text weight="medium">{t('streak', {days: view.streak})}</Text>
              </HStack>
              <HStack gap={1} vAlign="center">
                <Trophy size={16} aria-hidden="true" />
                <Text weight="medium">{t('longest', {days: view.longestStreak})}</Text>
              </HStack>
            </HStack>
          </HStack>
          <ActivityMap
            grid={view.activity.grid}
            activeDays={view.activity.activeDays}
            weeks={view.activity.weeks}
            size="full"
          />
          {view.activity.activeDays === 0 ? (
            <Text color="secondary">{t('activityEmpty')}</Text>
          ) : null}
        </Stack>
      </Card>

      <div className={styles.twoUp}>
        {/* 2. Score trend ---------------------------------------------- */}
        <Card padding={5}>
          <Stack gap={3}>
            <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
              <Heading level={2}>{t('trend')}</Heading>
              {view.trend.length > 0 ? (
                <Text type="supporting" color="secondary">
                  {t('trendCount', {count: view.trend.length})}
                </Text>
              ) : null}
            </HStack>
            {view.trend.length === 0 ? (
              <EmptyState
                icon={<ChartLine size={32} aria-hidden="true" />}
                title={t('trendEmptyTitle')}
                description={t('trendEmpty')}
                actions={
                  <Button as={Link} href="/s/tests" variant="primary" label={t('takeMock')} />
                }
              />
            ) : (
              <>
                <TrendChart points={view.trend} />
                <HStack gap={4} wrap="wrap">
                  <HStack gap={1} vAlign="center">
                    <span className={styles.keyYou} aria-hidden="true" />
                    <Text type="supporting">{t('keyYou')}</Text>
                  </HStack>
                  {view.classAverageShown ? (
                    <HStack gap={1} vAlign="center">
                      <span className={styles.keyClass} aria-hidden="true" />
                      <Text type="supporting">{t('keyClass')}</Text>
                    </HStack>
                  ) : (
                    <Text type="supporting" color="secondary">
                      {t('classHidden')}
                    </Text>
                  )}
                </HStack>
              </>
            )}
          </Stack>
        </Card>

        {/* 6. Estimated board score ------------------------------------ */}
        <Card padding={5}>
          <Stack gap={2}>
            <Heading level={2}>{t('estimateTitle')}</Heading>
            {view.estimate ? (
              <>
                <Text type="display-3">
                  {view.estimate.low === view.estimate.high
                    ? t('estimateOne', {score: view.estimate.low, total: view.estimate.total})
                    : t('estimate', {
                        low: view.estimate.low,
                        high: view.estimate.high,
                        total: view.estimate.total,
                      })}
                </Text>
                <Text type="supporting" color="secondary">
                  {t('estimateNote')}
                </Text>
              </>
            ) : (
              <Text color="secondary">{t('estimateEmpty')}</Text>
            )}
          </Stack>
        </Card>
      </div>

      {/* 3. Chapter strength -------------------------------------------- */}
      <Card padding={5}>
        <Stack gap={3}>
          <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
            <Heading level={2}>{t('chapters')}</Heading>
            <Text type="supporting" color="secondary">
              {t('chaptersNote')}
            </Text>
          </HStack>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{t('colChapter')}</th>
                  <th>{t('colAccuracy')}</th>
                  <th>{t('colBoardMarks')}</th>
                  <th>{t('colAtRisk')}</th>
                </tr>
              </thead>
              <tbody>
                {view.chapters.map((chapter) => (
                  <tr key={chapter.code}>
                    <td>
                      <Link
                        className={styles.rowLink}
                        href={`/s/practice/session?chapter=${encodeURIComponent(chapter.code)}`}
                      >
                        {chapter.name}
                      </Link>
                    </td>
                    <td>
                      {chapter.accuracy === null ? (
                        <Text color="secondary">{t('notTried')}</Text>
                      ) : (
                        <Badge
                          variant={BAND_VARIANT[accuracyBand(chapter.accuracy)]}
                          label={percent(chapter.accuracy)}
                        />
                      )}
                    </td>
                    <td>{chapter.boardMarks}</td>
                    <td className={styles.strong}>
                      {t('marksAtRisk', {marks: Math.round(chapter.atRisk * 10) / 10})}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {view.chapters.every((chapter) => chapter.accuracy === null) ? (
            <Text color="secondary">{t('chaptersEmpty')}</Text>
          ) : null}
        </Stack>
      </Card>

      <div className={styles.twoUp}>
        {/* 4. Question types -------------------------------------------- */}
        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('types')}</Heading>
            {view.types.every((type) => type.accuracy === null) ? (
              <Text color="secondary">{t('typesEmpty')}</Text>
            ) : null}
            {view.types.map((type) => (
              <Link
                key={type.type}
                href={`/s/practice/session?type=${type.type}`}
                className={styles.barLink}
              >
                <BarRow
                  label={`${type.label} · ${type.name}`}
                  value={type.accuracy ?? 0}
                  caption={percent(type.accuracy)}
                  band={accuracyBand(type.accuracy)}
                />
              </Link>
            ))}
          </Stack>
        </Card>

        {/* 5. Weak concepts --------------------------------------------- */}
        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('weak')}</Heading>
            {view.weak.length === 0 ? (
              <Text color="secondary">{t('weakEmpty')}</Text>
            ) : (
              <>
                {view.weak.map((concept) => (
                  <HStack key={concept.code} gap={3} vAlign="center" hAlign="between">
                    <Stack gap={0}>
                      <Text weight="medium">{concept.name}</Text>
                      <Text type="supporting" color="secondary">
                        {concept.chapterName}
                      </Text>
                    </Stack>
                    <Badge
                      variant={BAND_VARIANT[accuracyBand(concept.accuracy)]}
                      label={percent(concept.accuracy)}
                    />
                  </HStack>
                ))}
                <Button
                  as={Link}
                  href={`/s/practice/session?concept=${view.weak
                    .map((concept) => encodeURIComponent(concept.code))
                    .join(',')}`}
                  variant="primary"
                  label={t('practiseThese')}
                />
              </>
            )}
          </Stack>
        </Card>
      </div>
    </Stack>
  );
}
