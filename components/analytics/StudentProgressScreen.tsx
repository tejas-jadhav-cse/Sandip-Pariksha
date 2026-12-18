import {getTranslations} from 'next-intl/server';
import {ChartLine, Flame, Trophy} from 'lucide-react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {Token} from '@astryxdesign/core/Token';
import {accuracyBand} from '@/lib/analytics/readiness';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {ActivityMap} from './ActivityMap';
import {BarRow} from './Chart';
import {TrendChart} from './TrendChart';
import type {StudentProgressView} from './types';

/**
 * My progress (v2 §6), top to bottom: activity, score trend, chapter
 * strength, question types, weak concepts, estimated board score.
 *
 * On the Astryx dashboard template (D-137): each block is a section heading
 * over its chart or table in a card, paired blocks side by side in a Grid
 * that folds to one column on a phone, and the chapter list a Table.
 *
 * Rows and bars that lead somewhere are links: a chapter row opens practice
 * for that chapter, a type bar practice for that type, "Practise these" a
 * session on the weak concepts.
 */

const BAND_VARIANT = {none: 'neutral', low: 'error', mid: 'warning', high: 'success'} as const;

/** A legend swatch for the trend chart: its line, solid or dashed. */
function LegendLine({isDashed = false}: {isDashed?: boolean}) {
  return (
    <svg width={20} height={4} viewBox="0 0 20 4" aria-hidden="true">
      <line
        x1={0}
        x2={20}
        y1={2}
        y2={2}
        stroke={isDashed ? 'var(--color-text-secondary)' : 'var(--color-accent)'}
        strokeWidth={2}
        strokeDasharray={isDashed ? '4 3' : undefined}
      />
    </svg>
  );
}

export async function StudentProgressScreen({view}: {view: StudentProgressView}) {
  const t = await getTranslations('progress');
  const percent = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`);

  return (
    <PageFrame title={t('title')} subtitle={t('subtitle')} width="wide">
      {/* 1. Activity ------------------------------------------------------ */}
      <PageSection
        title={t('activity')}
        actions={
          <>
            <Token
              icon={<Flame size={16} aria-hidden="true" />}
              label={t('streak', {days: view.streak})}
            />
            <Token
              icon={<Trophy size={16} aria-hidden="true" />}
              label={t('longest', {days: view.longestStreak})}
            />
          </>
        }
      >
        <Card padding={5}>
          <VStack gap={3}>
            <ActivityMap
              grid={view.activity.grid}
              activeDays={view.activity.activeDays}
              weeks={view.activity.weeks}
              size="full"
            />
            {view.activity.activeDays === 0 ? (
              <Text color="secondary">{t('activityEmpty')}</Text>
            ) : null}
          </VStack>
        </Card>
      </PageSection>

      {/* Side-by-side cards share a height (D-120): each section's card
          fills what its grid cell leaves under the heading. */}
      <Grid columns={{minWidth: 320, max: 2}} gap={6}>
        {/* 2. Score trend ------------------------------------------------ */}
        <PageSection
          title={t('trend')}
          // Beside the heading, not under it, so this card's top lines up
          // with the estimate's.
          actions={
            view.trend.length > 0 ? (
              <Text type="supporting" color="secondary">
                {t('trendCount', {count: view.trend.length})}
              </Text>
            ) : undefined
          }
        >
          <StackItem size="fill">
            <Card padding={5} height="100%">
              {view.trend.length === 0 ? (
                <EmptyState
                  icon={<ChartLine size={32} aria-hidden="true" />}
                  title={t('trendEmptyTitle')}
                  description={t('trendEmpty')}
                  actions={<Button href="/s/tests" variant="primary" label={t('takeMock')} />}
                />
              ) : (
                <VStack gap={3}>
                  <TrendChart points={view.trend} />
                  <HStack gap={4} wrap="wrap">
                    <HStack gap={2} vAlign="center">
                      <LegendLine />
                      <Text type="supporting">{t('keyYou')}</Text>
                    </HStack>
                    {view.classAverageShown ? (
                      <HStack gap={2} vAlign="center">
                        <LegendLine isDashed />
                        <Text type="supporting">{t('keyClass')}</Text>
                      </HStack>
                    ) : (
                      <Text type="supporting" color="secondary">
                        {t('classHidden')}
                      </Text>
                    )}
                  </HStack>
                </VStack>
              )}
            </Card>
          </StackItem>
        </PageSection>

        {/* 6. Estimated board score ------------------------------------- */}
        <PageSection title={t('estimateTitle')}>
          <StackItem size="fill">
            <Card padding={5} height="100%">
              {view.estimate ? (
                <VStack gap={2}>
                  <Text type="display-3" hasTabularNumbers>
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
                </VStack>
              ) : (
                <Text color="secondary">{t('estimateEmpty')}</Text>
              )}
            </Card>
          </StackItem>
        </PageSection>
      </Grid>

      {/* 3. Chapter strength ---------------------------------------------- */}
      <PageSection title={t('chapters')} description={t('chaptersNote')}>
        <Card padding={2}>
          <VStack gap={2}>
            <Table density="compact" dividers="rows" hasHover>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{t('colChapter')}</TableHeaderCell>
                  <TableHeaderCell>{t('colAccuracy')}</TableHeaderCell>
                  <TableHeaderCell>{t('colBoardMarks')}</TableHeaderCell>
                  <TableHeaderCell>{t('colAtRisk')}</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.chapters.map((chapter) => (
                  <TableRow key={chapter.code}>
                    <TableCell>
                      <AstryxLink
                        href={`/s/practice/session?chapter=${encodeURIComponent(chapter.code)}`}
                        color="primary"
                        weight="medium"
                      >
                        {chapter.name}
                      </AstryxLink>
                    </TableCell>
                    <TableCell>
                      {chapter.accuracy === null ? (
                        <Text color="secondary">{t('notTried')}</Text>
                      ) : (
                        <Badge
                          variant={BAND_VARIANT[accuracyBand(chapter.accuracy)]}
                          label={percent(chapter.accuracy)}
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      <Text hasTabularNumbers>{chapter.boardMarks}</Text>
                    </TableCell>
                    <TableCell>
                      <Text weight="semibold" hasTabularNumbers>
                        {t('marksAtRisk', {marks: Math.round(chapter.atRisk * 10) / 10})}
                      </Text>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {view.chapters.every((chapter) => chapter.accuracy === null) ? (
              <HStack padding={2}>
                <Text color="secondary">{t('chaptersEmpty')}</Text>
              </HStack>
            ) : null}
          </VStack>
        </Card>
      </PageSection>

      <Grid columns={{minWidth: 320, max: 2}} gap={6}>
        {/* 4. Question types --------------------------------------------- */}
        <PageSection title={t('types')}>
          <StackItem size="fill">
            <Card padding={2} height="100%">
              <VStack gap={2}>
                {view.types.every((type) => type.accuracy === null) ? (
                  <HStack padding={2}>
                    <Text color="secondary">{t('typesEmpty')}</Text>
                  </HStack>
                ) : null}
                {/* Each bar is a link row: it opens practice for that type. */}
                <List density="compact">
                  {view.types.map((type) => (
                    <ListItem
                      key={type.type}
                      href={`/s/practice/session?type=${type.type}`}
                      label={
                        <BarRow
                          label={`${type.label} · ${type.name}`}
                          value={type.accuracy ?? 0}
                          caption={percent(type.accuracy)}
                          band={accuracyBand(type.accuracy)}
                        />
                      }
                    />
                  ))}
                </List>
              </VStack>
            </Card>
          </StackItem>
        </PageSection>

        {/* 5. Weak concepts ---------------------------------------------- */}
        <PageSection title={t('weak')}>
          <StackItem size="fill">
            <Card padding={view.weak.length === 0 ? 5 : 2} height="100%">
              {view.weak.length === 0 ? (
                <Text color="secondary">{t('weakEmpty')}</Text>
              ) : (
                <VStack gap={2}>
                  <List hasDividers density="compact">
                    {view.weak.map((concept) => (
                      <ListItem
                        key={concept.code}
                        label={concept.name}
                        description={concept.chapterName}
                        endContent={
                          <Badge
                            variant={BAND_VARIANT[accuracyBand(concept.accuracy)]}
                            label={percent(concept.accuracy)}
                          />
                        }
                      />
                    ))}
                  </List>
                  <HStack padding={2}>
                    <Button
                      href={`/s/practice/session?concept=${view.weak
                        .map((concept) => encodeURIComponent(concept.code))
                        .join(',')}`}
                      variant="primary"
                      label={t('practiseThese')}
                    />
                  </HStack>
                </VStack>
              )}
            </Card>
          </StackItem>
        </PageSection>
      </Grid>
    </PageFrame>
  );
}
