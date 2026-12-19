import {getTranslations} from 'next-intl/server';
import {ChartLine, FileText, Flame, Trophy} from 'lucide-react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Token} from '@astryxdesign/core/Token';
import {accuracyBand} from '@/lib/analytics/readiness';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {ActivityMap} from './ActivityMap';
import {BarRow} from './Chart';
import {ResultList} from './ResultList';
import {ResultsPager} from './ResultsPager';
import {TrendChart} from './TrendChart';
import type {StudentProgressView} from './types';

/**
 * My progress (v2 §6), top to bottom: activity, score trend and estimated
 * board score, chapter strength, question types, weak concepts, and every
 * submitted paper.
 *
 * On the Astryx dashboard template (D-137): each block is a section heading
 * over its chart or rows in a card, paired blocks side by side in a Grid that
 * folds to one column on a phone. Lists are rows (Astryx List), which fit a
 * 390px screen where a four-column table did not.
 *
 * Rows and bars that lead somewhere are links: a chapter row opens practice
 * for that chapter, a type bar practice for that type, "Practise these" a
 * session on the weak concepts, a result row (or a trend point) that
 * paper's result.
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
  const rounded = (value: number) => Math.round(value * 10) / 10;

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
              streak={view.streak}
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
                  {view.estimate.waiting > 0 ? (
                    <Text type="supporting" color="secondary">
                      {t('estimateWaitingNewer', {count: view.estimate.waiting})}
                    </Text>
                  ) : null}
                </VStack>
              ) : (
                <VStack gap={2}>
                  <Text color="secondary">{t('estimateEmpty')}</Text>
                  {view.estimateWaiting > 0 ? (
                    <Text type="supporting" color="secondary">
                      {t('estimateWaiting', {count: view.estimateWaiting})}
                    </Text>
                  ) : null}
                </VStack>
              )}
            </Card>
          </StackItem>
        </PageSection>
      </Grid>

      {/* 3. Chapter strength ---------------------------------------------- */}
      <PageSection title={t('chapters')} description={t('chaptersNote')}>
        <Card padding={2}>
          <VStack gap={2}>
            <List hasDividers>
              {view.chapters.map((chapter) => (
                <ListItem
                  key={chapter.code}
                  href={`/s/practice/session?chapter=${encodeURIComponent(chapter.code)}`}
                  label={chapter.name}
                  description={t('chapterLine', {
                    marks: chapter.boardMarks,
                    risk: rounded(chapter.atRisk),
                  })}
                  endContent={
                    chapter.accuracy === null ? (
                      <Text type="supporting" color="secondary">
                        {t('notTried')}
                      </Text>
                    ) : (
                      <Badge
                        variant={BAND_VARIANT[accuracyBand(chapter.accuracy)]}
                        label={percent(chapter.accuracy)}
                      />
                    )
                  }
                />
              ))}
            </List>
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
                        href={`/s/practice/session?concept=${encodeURIComponent(concept.code)}`}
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

      {/* 7. Every submitted paper — where Home's "All results" leads. ------ */}
      <VStack id="results">
        <PageSection
          title={t('results')}
          actions={
            view.results.total > 0 ? (
              <Text type="supporting" color="secondary">
                {t('resultsCount', {count: view.results.total})}
              </Text>
            ) : undefined
          }
        >
          <Card padding={view.results.rows.length === 0 ? 5 : 2}>
            {view.results.rows.length === 0 ? (
              <EmptyState
                icon={<FileText size={32} aria-hidden="true" />}
                title={t('resultsEmptyTitle')}
                description={t('resultsEmpty')}
                actions={<Button href="/s/tests" variant="primary" label={t('takeMock')} />}
              />
            ) : (
              <VStack gap={2}>
                <ResultList rows={view.results.rows} />
                {view.results.pages > 1 ? (
                  <HStack padding={2} hAlign="center">
                    <ResultsPager page={view.results.page} pages={view.results.pages} />
                  </HStack>
                ) : null}
              </VStack>
            )}
          </Card>
        </PageSection>
      </VStack>
    </PageFrame>
  );
}
