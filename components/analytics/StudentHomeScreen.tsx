import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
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
import {Token} from '@astryxdesign/core/Token';
import {CalendarDays, FileText, Flame, Map as MapIcon, PencilLine} from 'lucide-react';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';
import {HomeSearchBar} from '@/components/search/HomeSearchBar';
import {NotesProvider} from '@/components/notes/NotesProvider';
import {NotesAction, NotesPanel} from '@/components/notes/NotesPanels';
import {ActivityMap} from './ActivityMap';
import {BarRow, Ring} from './Chart';
import type {StudentHomeView} from './types';

/**
 * The student's Home (D-121), on the Astryx dashboard template (D-137).
 *
 * Read top to bottom, it is the order a student should look: who and how
 * long to the exam (the header); search; a live exam if there is one now;
 * three ways to start; how they are doing; what to revise; their activity;
 * the syllabus and their last results. Notes sit in the frame's side panel,
 * open until the student hides them.
 *
 * A server component. The search bar, the activity map's tooltips and the
 * notes (browser-only, D-121) are the client islands.
 */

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
        {liveExam ? (
          <Card padding={5}>
            <HStack gap={5} vAlign="center" hAlign="between" wrap="wrap">
              <VStack gap={2}>
                <HStack gap={2}>
                  <Badge
                    variant={liveExam.open ? 'error' : 'warning'}
                    label={liveExam.open ? t('liveNow') : t('liveToday')}
                  />
                </HStack>
                <Heading level={2}>{liveExam.title}</Heading>
                <Text color="secondary">
                  {t('liveMeta', {
                    at: liveExam.scheduledAt,
                    marks: liveExam.totalMarks,
                    minutes: liveExam.durationMin ?? 0,
                  })}
                </Text>
              </VStack>
              <Button
                href={`/s/live/${liveExam.code}`}
                variant="primary"
                size="lg"
                label={t('openLobby')}
                isDisabled={!liveExam.open}
              />
            </HStack>
          </Card>
        ) : null}

        {/* --- Quick start ------------------------------------------------ */}
        <PageSection title={t('quickStart')}>
          <Grid columns={{minWidth: 260, max: 3}} gap={4}>
            <ClickableCard label={t('bento.practiseTitle')} href="/s/practice" padding={5}>
              <VStack gap={2}>
                <PencilLine size={20} aria-hidden="true" />
                <Heading level={3}>{t('bento.practiseTitle')}</Heading>
                <Text color="secondary">{t('bento.practiseLine')}</Text>
                {view.chapters.length > 0 ? (
                  <HStack as="nav" aria-label={t('bento.chapters')} gap={2} wrap="wrap">
                    {view.chapters.map((chapter) => (
                      <Token
                        key={chapter.code}
                        label={String(chapter.number ?? chapter.name)}
                        description={t('bento.chapterChip', {
                          number: chapter.number ?? '',
                          name: chapter.title ?? chapter.name,
                        })}
                        href={`/s/practice/session?chapter=${encodeURIComponent(chapter.code)}`}
                      />
                    ))}
                  </HStack>
                ) : null}
              </VStack>
            </ClickableCard>

            <ClickableCard label={t('bento.mockTitle')} href="/s/tests" padding={5}>
              <VStack gap={2}>
                <FileText size={20} aria-hidden="true" />
                <Heading level={3}>{t('bento.mockTitle')}</Heading>
                <Text color="secondary">{t('bento.mockLine')}</Text>
              </VStack>
            </ClickableCard>

            <ClickableCard label={t('bento.roadmapsTitle')} href="/s/roadmap" padding={5}>
              <VStack gap={2}>
                <MapIcon size={20} aria-hidden="true" />
                <Heading level={3}>{t('bento.roadmapsTitle')}</Heading>
                <Text color="secondary">{t('bento.roadmapsLine')}</Text>
              </VStack>
            </ClickableCard>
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
                  ? t('readinessDelta', {delta: view.readinessDelta})
                  : view.fullMockCount === 0
                    ? t('readinessNew')
                    : t('readinessNoHistory')
              }
              media={
                <Ring
                  value={view.readiness}
                  size={64}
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
            <Card padding={2}>
              {view.weak.length === 0 ? (
                <Text color="secondary">{t('weakNone')}</Text>
              ) : (
                <VStack gap={2}>
                  <List hasDividers density="compact">
                    {view.weak.map((concept) => (
                      <ListItem
                        key={concept.code}
                        label={concept.name}
                        endContent={
                          <Badge
                            variant={
                              concept.band === 'low'
                                ? 'error'
                                : concept.band === 'mid'
                                  ? 'warning'
                                  : 'success'
                            }
                            label={`${Math.round(concept.accuracy * 100)}%`}
                          />
                        }
                      />
                    ))}
                  </List>
                  <HStack padding={2}>
                    <AstryxLink href="/s/practice">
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
                      <AstryxLink href="/s/tests?tab=series">{t('startPaper')}</AstryxLink>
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
            />
          </Card>
        </PageSection>

        {/* --- Syllabus progress and recent results ------------------------- */}
        <Grid columns={{minWidth: 320, max: 2}} gap={6}>
          <PageSection title={t('syllabusProgress')} description={t('boardMarksPerChapter')}>
            <Card padding={5}>
              <VStack gap={4}>
                {view.chapters.map((chapter) => (
                  <BarRow
                    key={chapter.code}
                    label={chapter.name}
                    value={chapter.progress}
                    caption={`${Math.round(chapter.progress * 100)}%`}
                    trailing={t('marks', {marks: chapter.boardMarks})}
                  />
                ))}
              </VStack>
            </Card>
          </PageSection>

          <PageSection
            title={t('recentResults')}
            actions={<AstryxLink href="/s/progress">{t('allResults')}</AstryxLink>}
          >
            <Card padding={view.results.length === 0 ? 5 : 2}>
              {view.results.length === 0 ? (
                <Text color="secondary">{t('noResults')}</Text>
              ) : (
                <Table density="compact" dividers="rows" hasHover>
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>{t('col.test')}</TableHeaderCell>
                      <TableHeaderCell>{t('col.type')}</TableHeaderCell>
                      <TableHeaderCell>{t('col.score')}</TableHeaderCell>
                      <TableHeaderCell>{t('col.status')}</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.results.map((result) => (
                      <TableRow key={result.id}>
                        <TableCell>
                          <AstryxLink href={`/s/result/${result.id}`}>{result.title}</AstryxLink>
                        </TableCell>
                        <TableCell>
                          <Text color="secondary">{t(`kind.${result.kindKey}`)}</Text>
                        </TableCell>
                        <TableCell>
                          <Text weight="semibold" hasTabularNumbers>
                            {result.score}
                          </Text>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={result.pending ? 'warning' : 'success'}
                            label={result.pending ? t('pending') : t('checked')}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Card>
          </PageSection>
        </Grid>
      </PageFrame>
    </NotesProvider>
  );
}
