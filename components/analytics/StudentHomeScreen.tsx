import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Token} from '@astryxdesign/core/Token';
import {CalendarDays, FileText, Flame, Map as MapIcon, PencilLine} from 'lucide-react';
import {HomeSearchBar} from '@/components/search/HomeSearchBar';
import {NotesProvider} from '@/components/notes/NotesProvider';
import {NotesFab, NotesHeaderButton, NotesRail} from '@/components/notes/NotesPanels';
import notesStyles from '@/components/notes/Notes.module.css';
import {ActivityMap} from './ActivityMap';
import styles from './Analytics.module.css';
import home from './Home.module.css';
import {BarRow, Ring} from './Chart';
import type {StudentHomeView} from './types';

/**
 * The student's Home (D-121; design rationale in DECISIONS.md).
 *
 * Read top to bottom, it is the order a student should look: who and how
 * long to the exam; search; a live exam if there is one now; three ways to
 * start (the quick-start bento); how they are doing; what to revise; their
 * activity; the syllabus and their last results. Notes live beside it in a
 * rail, closed until opened.
 *
 * Exactly one thing carries the accent on a screen: the large "Practise a
 * chapter" tile — or, when a live exam is on, that card's "Open lobby".
 *
 * A server component. The search bar, the activity map's tooltips and the
 * notes (browser-only, D-121) are the client islands.
 */

export async function StudentHomeScreen({view}: {view: StudentHomeView}) {
  const t = await getTranslations('home');
  const {series, liveExam} = view;
  // When a live exam is on, its button is the one accent on the page.
  const isTileAccent = !liveExam;

  return (
    <NotesProvider userId={view.userId}>
      <div className={home.layout}>
        <Stack gap={8} className={home.main}>
          {/* --- Greeting, countdown, streak ------------------------------ */}
          <header className={home.header}>
            <div className={home.headerTop}>
              <div className={home.titleRow}>
                <Heading
                  level={1}
                  type="display-1"
                  className={home.greetingTitle}
                  textWrap="balance"
                >
                  {t(`greeting.${view.partOfDay}`, {name: view.name})}
                </Heading>
                {view.examDaysLeft !== null ? (
                  <Token
                    size="lg"
                    icon={<CalendarDays size={16} aria-hidden="true" />}
                    label={
                      view.examDaysLeft === 0
                        ? t('countdownToday')
                        : t('countdown', {days: view.examDaysLeft})
                    }
                  />
                ) : null}
              </div>
              <div className={notesStyles.headerSlot}>
                <NotesHeaderButton />
              </div>
            </div>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <Text color="secondary">{view.classLine}</Text>
              {view.streak > 0 ? (
                <Token
                  icon={<Flame size={16} aria-hidden="true" />}
                  label={t('streak', {days: view.streak})}
                />
              ) : null}
            </HStack>
          </header>

          <HomeSearchBar />

          {/* --- A live exam today (only when there is one) --------------- */}
          {liveExam ? (
            <Card padding={5}>
              <HStack gap={5} vAlign="center" hAlign="between" wrap="wrap">
                <Stack gap={2}>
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
                </Stack>
                <Button
                  as={Link}
                  href={`/s/live/${liveExam.code}`}
                  variant="primary"
                  size="lg"
                  label={t('openLobby')}
                  isDisabled={!liveExam.open}
                />
              </HStack>
            </Card>
          ) : null}

          {/* --- Quick start ---------------------------------------------- */}
          <section className={home.section} aria-label={t('quickStart')}>
            <Heading level={2}>{t('quickStart')}</Heading>
            <div className={home.bento}>
              <Card
                padding={6}
                className={`${home.tile} ${home.large} ${isTileAccent ? home.accent : ''}`}
              >
                <span
                  className={`${home.iconBox} ${isTileAccent ? home.iconAccent : home.iconBlue}`}
                  aria-hidden="true"
                >
                  <PencilLine size={20} />
                </span>
                <Heading level={3}>
                  <Link href="/s/practice" className={home.stretch}>
                    {t('bento.practiseTitle')}
                  </Link>
                </Heading>
                <Text color="secondary">{t('bento.practiseLine')}</Text>
                {view.chapters.length > 0 ? (
                  <nav className={home.chips} aria-label={t('bento.chapters')}>
                    {view.chapters.map((chapter) => (
                      <Token
                        key={chapter.code}
                        size="lg"
                        label={String(chapter.number ?? chapter.name)}
                        description={t('bento.chapterChip', {
                          number: chapter.number ?? '',
                          name: chapter.title ?? chapter.name,
                        })}
                        href={`/s/practice/session?chapter=${encodeURIComponent(chapter.code)}`}
                      />
                    ))}
                  </nav>
                ) : null}
              </Card>

              <Card padding={5} className={home.tile}>
                <span className={`${home.iconBox} ${home.iconBlue}`} aria-hidden="true">
                  <FileText size={20} />
                </span>
                <Heading level={3}>
                  <Link href="/s/tests" className={home.stretch}>
                    {t('bento.mockTitle')}
                  </Link>
                </Heading>
                <Text color="secondary">{t('bento.mockLine')}</Text>
              </Card>

              <Card padding={5} className={home.tile}>
                <span className={`${home.iconBox} ${home.iconGreen}`} aria-hidden="true">
                  <MapIcon size={20} />
                </span>
                <Heading level={3}>
                  <Link href="/s/roadmap" className={home.stretch}>
                    {t('bento.roadmapsTitle')}
                  </Link>
                </Heading>
                <Text color="secondary">{t('bento.roadmapsLine')}</Text>
              </Card>
            </div>
          </section>

          {/* --- Your progress: three numbers, one chunk ------------------- */}
          <section className={home.section}>
            <div className={home.sectionHead}>
              <Heading level={2}>{t('progressTitle')}</Heading>
              <AstryxLink href="/s/progress">{t('activityMore')}</AstryxLink>
            </div>
            <Card padding={5}>
              <div className={home.stats}>
                <div className={home.stat}>
                  <Ring
                    value={view.readiness}
                    label={t('readinessLabel', {value: view.readiness})}
                  />
                  <Stack gap={0}>
                    <span className={styles.kpiLabel}>{t('readiness')}</span>
                    <span className={styles.kpiValue}>
                      {view.readiness}
                      <span className={styles.kpiUnit}> / 100</span>
                    </span>
                    <span className={deltaClass(view.readinessDelta)}>
                      {view.readinessDelta !== null
                        ? t('readinessDelta', {delta: view.readinessDelta})
                        : view.fullMockCount === 0
                          ? t('readinessNew')
                          : t('readinessNoHistory')}
                    </span>
                  </Stack>
                </div>
                <Stack gap={1}>
                  <span className={styles.kpiLabel}>{t('avgMock')}</span>
                  <span className={styles.kpiValue}>
                    {view.mockAverage ?? '—'}
                    {view.mockAverage ? <span className={styles.kpiUnit}> / 80</span> : null}
                  </span>
                  <Text type="supporting" color="secondary">
                    {view.mockAverage ? t('avgMockNote') : t('avgMockNone')}
                  </Text>
                </Stack>
                <Stack gap={1}>
                  <span className={styles.kpiLabel}>{t('testsTaken')}</span>
                  <span className={styles.kpiValue}>{view.testsTaken}</span>
                  <Text type="supporting" color="secondary">
                    {t('testsNote', {mocks: view.fullMockCount})}
                  </Text>
                </Stack>
              </div>
            </Card>
          </section>

          {/* --- What to revise, and the series ---------------------------- */}
          <div className={home.pair}>
            <section className={home.section}>
              <Heading level={2}>{t('weak')}</Heading>
              <Card padding={5}>
                <Stack gap={3}>
                  {view.weak.length === 0 ? (
                    <Text color="secondary">{t('weakNone')}</Text>
                  ) : (
                    <>
                      {view.weak.map((concept) => (
                        <div key={concept.code} className={styles.listRow}>
                          <Text>{concept.name}</Text>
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
                        </div>
                      ))}
                      <AstryxLink href="/s/practice">
                        {t('practiseWeak', {count: view.weak.length})}
                      </AstryxLink>
                    </>
                  )}
                </Stack>
              </Card>
            </section>

            {series ? (
              <section className={home.section}>
                <Heading level={2}>{t('series')}</Heading>
                <Card padding={5}>
                  <Stack gap={3}>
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
                    <div className={styles.segments}>
                      {Array.from({length: series.total}, (_, index) => (
                        <span
                          key={index}
                          className={`${styles.segment} ${
                            index < series.done
                              ? styles.segmentDone
                              : index === series.done
                                ? styles.segmentNow
                                : ''
                          }`}
                        />
                      ))}
                    </div>
                    <div className={styles.listRow}>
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
                    </div>
                  </Stack>
                </Card>
              </section>
            ) : null}
          </div>

          {/* --- Activity -------------------------------------------------- */}
          <section className={home.section}>
            <Heading level={2}>{t('activity')}</Heading>
            <Card padding={5}>
              <ActivityMap
                grid={view.activity.grid}
                activeDays={view.activity.activeDays}
                weeks={view.activity.weeks}
              />
            </Card>
          </section>

          {/* --- Syllabus progress and recent results ---------------------- */}
          <div className={home.pair}>
            <section className={home.section}>
              <div className={home.sectionHead}>
                <Heading level={2}>{t('syllabusProgress')}</Heading>
                <Text type="supporting" color="secondary">
                  {t('boardMarksPerChapter')}
                </Text>
              </div>
              <Card padding={5}>
                <Stack gap={4}>
                  {view.chapters.map((chapter) => (
                    <BarRow
                      key={chapter.code}
                      label={chapter.name}
                      value={chapter.progress}
                      caption={`${Math.round(chapter.progress * 100)}%`}
                      trailing={t('marks', {marks: chapter.boardMarks})}
                    />
                  ))}
                </Stack>
              </Card>
            </section>

            <section className={home.section}>
              <div className={home.sectionHead}>
                <Heading level={2}>{t('recentResults')}</Heading>
                <AstryxLink href="/s/progress">{t('allResults')}</AstryxLink>
              </div>
              <Card padding={5}>
                {view.results.length === 0 ? (
                  <Text color="secondary">{t('noResults')}</Text>
                ) : (
                  <div className={styles.tableScroll}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>{t('col.test')}</th>
                          <th>{t('col.type')}</th>
                          <th>{t('col.score')}</th>
                          <th>{t('col.status')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {view.results.map((result) => (
                          <tr key={result.id}>
                            <td className={styles.strong}>
                              <Link href={`/s/result/${result.id}`}>{result.title}</Link>
                            </td>
                            <td className={styles.muted}>{t(`kind.${result.kindKey}`)}</td>
                            <td className={styles.strong}>{result.score}</td>
                            <td>
                              <Badge
                                variant={result.pending ? 'warning' : 'success'}
                                label={result.pending ? t('pending') : t('checked')}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </section>
          </div>
        </Stack>

        <div className={notesStyles.railSlot}>
          <NotesRail />
        </div>
      </div>
      <NotesFab />
    </NotesProvider>
  );
}

function deltaClass(delta: number | null): string | undefined {
  if (delta === null || delta === 0) return styles.muted;
  return delta > 0 ? styles.good : styles.bad;
}
