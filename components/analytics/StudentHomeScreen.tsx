import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Token} from '@astryxdesign/core/Token';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import {CalendarDays, FileText, Flame, Map as MapIcon, PencilLine} from 'lucide-react';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';
import {HomeSearchBar} from '@/components/search/HomeSearchBar';
import {NotesProvider} from '@/components/notes/NotesProvider';
import {NotesAction, NotesPanel} from '@/components/notes/NotesPanels';
import {ActivityMap} from './ActivityMap';
import {BarRow, Ring} from './Chart';
import {HomeContinue} from './HomeContinue';
import {HomeLiveExam} from './HomeLiveExam';
import {ResultList} from './ResultList';
import type {StudentHomeView} from './types';

/**
 * The student's Home (D-121), on the Astryx dashboard template (D-137).
 *
 * Read top to bottom, it is the order a student should look: who and how
 * long to the exam (the header); search; a live exam if there is one today;
 * three ways to start; how they are doing; what to revise; their activity;
 * the syllabus and their last results. Notes sit in the frame's side panel,
 * open until the student hides them.
 *
 * A server component. The search bar, the live-exam card (which is told
 * whether this is a phone), the activity map's tooltips and the notes
 * (browser-only, D-121) are the client islands.
 */

const BAND_VARIANT = {none: 'neutral', low: 'error', mid: 'warning', high: 'success'} as const;

/** A practice session on these concepts (v2 §4), as My progress starts one. */
function conceptSession(codes: readonly string[]): string {
  return `/s/practice/session?concept=${codes.map(encodeURIComponent).join(',')}`;
}

export async function StudentHomeScreen({view}: {view: StudentHomeView}) {
  const t = await getTranslations('home');
  const {series, liveExam} = view;

  return (
    <NotesProvider userId={view.userId}>
      <PageFrame
        width="wide"
        titleType="display-3"
        title={t(`greeting.${view.partOfDay}`, {name: view.name})}
        subtitle={view.classLine}
        meta={
          <>
            {view.examDaysLeft !== null ? (
              <Token
                icon={<CalendarDays size={16} aria-hidden="true" />}
                label={
                  view.examDaysLeft === 0
                    ? t('countdownToday')
                    : t('countdown', {days: view.examDaysLeft})
                }
              />
            ) : null}
            {view.streak > 0 ? (
              <Token
                icon={<Flame size={16} aria-hidden="true" />}
                label={t('streak', {days: view.streak})}
              />
            ) : null}
          </>
        }
        actions={<NotesAction />}
        end={<NotesPanel />}
      >
        <HomeSearchBar />

        {/* --- A live exam today (only when there is one) ----------------- */}
        {liveExam ? <HomeLiveExam exam={liveExam} /> : null}

        {/* --- A timed paper left open (only when there is one) ----------- */}
        {view.openPaper ? <HomeContinue {...view.openPaper} /> : null}

        {/* --- Quick start ------------------------------------------------
            The large tile on one side and the two small ones stacked on the
            other, so three tiles never leave an empty fourth cell; one
            column on a narrow screen. */}
        <PageSection title={t('quickStart')}>
          <Grid columns={{minWidth: 300, max: 2}} gap={4}>
            <ClickableCard
              label={t('bento.practiseTitle')}
              href="/s/practice"
              padding={5}
              height="100%"
            >
              <VStack gap={2}>
                <PencilLine size={20} aria-hidden="true" />
                <Heading level={3}>{t('bento.practiseTitle')}</Heading>
                <Text color="secondary">{t('bento.practiseLine')}</Text>
                {view.chapters.length > 0 ? (
                  <VStack gap={2} paddingBlockStart={2}>
                    <Text type="supporting" color="secondary">
                      {t('bento.chapters')}
                    </Text>
                    <HStack as="nav" aria-label={t('bento.chapters')} gap={2} wrap="wrap">
                      {view.chapters.map((chapter) => {
                        const name = t('bento.chapterChip', {
                          number: chapter.number ?? '',
                          name: chapter.title ?? chapter.name,
                        });
                        return (
                          // The number alone is what fits; the chapter's
                          // name is the chip's accessible name and its
                          // tooltip.
                          <Tooltip key={chapter.code} content={name} hasHoverIndication={false}>
                            <Token
                              label={String(chapter.number ?? chapter.name)}
                              aria-label={name}
                              href={`/s/practice/session?chapter=${encodeURIComponent(chapter.code)}`}
                            />
                          </Tooltip>
                        );
                      })}
                    </HStack>
                  </VStack>
                ) : null}
              </VStack>
            </ClickableCard>

            <VStack gap={4}>
              <StackItem size="fill">
                <ClickableCard
                  label={t('bento.mockTitle')}
                  href="/s/tests"
                  padding={5}
                  height="100%"
                >
                  <VStack gap={2}>
                    <FileText size={20} aria-hidden="true" />
                    <Heading level={3}>{t('bento.mockTitle')}</Heading>
                    <Text color="secondary">{t('bento.mockLine')}</Text>
                  </VStack>
                </ClickableCard>
              </StackItem>
              <StackItem size="fill">
                <ClickableCard
                  label={t('bento.roadmapsTitle')}
                  href="/s/roadmap"
                  padding={5}
                  height="100%"
                >
                  <VStack gap={2}>
                    <MapIcon size={20} aria-hidden="true" />
                    <Heading level={3}>{t('bento.roadmapsTitle')}</Heading>
                    <Text color="secondary">{t('bento.roadmapsLine')}</Text>
                  </VStack>
                </ClickableCard>
              </StackItem>
            </VStack>
          </Grid>
        </PageSection>

        {/* --- Your progress: the scorecard template's tiles -------------- */}
        <PageSection
          title={t('progressTitle')}
          actions={<AstryxLink href="/s/progress">{t('activityMore')}</AstryxLink>}
        >
          <Grid columns={{minWidth: 220, max: 3}} gap={4}>
            <StatTile
              label={t('readiness')}
              value={view.readiness}
              unit="/ 100"
              hint={
                view.readinessDelta !== null
                  ? view.readinessDelta > 0
                    ? t('readinessUp', {delta: view.readinessDelta})
                    : view.readinessDelta < 0
                      ? t('readinessDown', {delta: -view.readinessDelta})
                      : t('readinessSame')
                  : view.fullMockCount === 0
                    ? t('readinessNew')
                    : t('readinessNoHistory')
              }
              media={
                <Ring
                  value={view.readiness}
                  size={64}
                  shape="gauge"
                  label={t('readinessLabel', {value: view.readiness})}
                />
              }
            />
            <StatTile
              label={t('avgMock')}
              value={view.mockAverage ?? '—'}
              unit={view.mockAverage ? '/ 80' : undefined}
              hint={view.mockAverage ? t('avgMockNote') : t('avgMockNone')}
            />
            <StatTile
              label={t('testsTaken')}
              value={view.testsTaken}
              hint={t('testsNote', {mocks: view.fullMockCount})}
            />
          </Grid>
        </PageSection>

        {/* --- What to revise, and the series ----------------------------- */}
        <Grid columns={{minWidth: 320, max: 2}} gap={6}>
          <PageSection title={t('weak')}>
            <Card padding={view.weak.length === 0 ? 5 : 2}>
              {view.weak.length === 0 ? (
                <Text color="secondary">{t('weakNone')}</Text>
              ) : (
                <VStack gap={2}>
                  {/* Each row practises that one concept. */}
                  <List hasDividers density="compact">
                    {view.weak.map((concept) => (
                      <ListItem
                        key={concept.code}
                        href={conceptSession([concept.code])}
                        label={concept.name}
                        endContent={
                          <Badge
                            variant={BAND_VARIANT[concept.band]}
                            label={`${Math.round(concept.accuracy * 100)}%`}
                          />
                        }
                      />
                    ))}
                  </List>
                  <HStack padding={2}>
                    <AstryxLink href={conceptSession(view.weak.map((concept) => concept.code))}>
                      {t('practiseWeak', {count: view.weak.length})}
                    </AstryxLink>
                  </HStack>
                </VStack>
              )}
            </Card>
          </PageSection>

          {series ? (
            <PageSection title={t('series')}>
              <Card padding={5}>
                <VStack gap={3}>
                  <Heading level={3}>
                    {/* The paper they can sit now, by its own number in the
                        series — never "done + 1", which reads "Paper 9 of 8"
                        once a student has finished. */}
                    {series.nextPosition
                      ? t('seriesPaper', {n: series.nextPosition, total: series.total})
                      : t('seriesDone', {done: series.done, total: series.total})}
                  </Heading>
                  <Text color="secondary">
                    {series.closesAt ? t('seriesCloses', {date: series.closesAt}) : series.name}
                  </Text>
                  <ProgressBar
                    value={series.done}
                    max={series.total}
                    variant="success"
                    label={t('seriesDone', {done: series.done, total: series.total})}
                    isLabelHidden
                  />
                  <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
                    <Text type="supporting" color="secondary">
                      {series.average
                        ? t('seriesAverage', {done: series.done, average: series.average})
                        : t('seriesNone')}
                    </Text>
                    {series.nextPaperId ? (
                      // The series list, where its open paper is started.
                      <AstryxLink href="/s/tests?tab=series">{t('openSeries')}</AstryxLink>
                    ) : (
                      <Text type="supporting" color="secondary">
                        {t('seriesNoneOpen')}
                      </Text>
                    )}
                  </HStack>
                </VStack>
              </Card>
            </PageSection>
          ) : null}
        </Grid>

        {/* --- Activity ----------------------------------------------------- */}
        <PageSection title={t('activity')}>
          <Card padding={5}>
            <ActivityMap
              grid={view.activity.grid}
              activeDays={view.activity.activeDays}
              weeks={view.activity.weeks}
              streak={view.streak}
            />
          </Card>
        </PageSection>

        {/* --- Syllabus progress and recent results ------------------------- */}
        <Grid columns={{minWidth: 320, max: 2}} gap={6}>
          <PageSection title={t('syllabusProgress')} description={t('boardMarksPerChapter')}>
            <Card padding={2}>
              {/* Each bar opens its chapter: topics, concepts and practice. */}
              <List density="compact">
                {view.chapters.map((chapter) => (
                  <ListItem
                    key={chapter.code}
                    href={`/s/syllabus/${encodeURIComponent(chapter.code)}`}
                    label={
                      <BarRow
                        label={chapter.name}
                        value={chapter.progress}
                        caption={`${Math.round(chapter.progress * 100)}%`}
                        trailing={t('marks', {marks: chapter.boardMarks})}
                      />
                    }
                  />
                ))}
              </List>
            </Card>
          </PageSection>

          <PageSection
            title={t('recentResults')}
            actions={<AstryxLink href="/s/progress#results">{t('allResults')}</AstryxLink>}
          >
            <Card padding={view.results.length === 0 ? 5 : 2}>
              {view.results.length === 0 ? (
                <Text color="secondary">{t('noResults')}</Text>
              ) : (
                <ResultList rows={view.results} />
              )}
            </Card>
          </PageSection>
        </Grid>
      </PageFrame>
    </NotesProvider>
  );
}
