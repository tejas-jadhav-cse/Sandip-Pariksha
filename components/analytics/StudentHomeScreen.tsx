import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './Analytics.module.css';
import {BarRow, Ring} from './Chart';
import type {StudentHomeView} from './types';

/**
 * The student's home — design/StudentHome.dc.html, and
 * design/StudentHomeMobile.dc.html on a phone.
 *
 * A server component: everything on it is read once and nothing is
 * interactive, so there is no reason to send a kilobyte of JavaScript to a
 * phone on a lab's wifi for it.
 *
 * The order is the design's and it is the order of urgency: a live exam you
 * can walk into now, then how ready you are, then where you left off, then
 * what is weak. A card is left out entirely when there is nothing in it — a
 * student with no live exam should not see an empty box telling them so.
 */

export async function StudentHomeScreen({view}: {view: StudentHomeView}) {
  const t = await getTranslations('home');
  // Pulled out so TypeScript keeps the narrowing inside the callbacks below.
  const {series, continueLearning, liveExam} = view;

  return (
    <Stack gap={6} className={styles.page}>
      <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
        <Stack gap={1}>
          <Heading level={1}>{t('greeting', {name: view.name})}</Heading>
          <Text color="secondary">
            {view.examDate ? t('examOn', {date: view.examDate}) : t('noExamDate')}
          </Text>
        </Stack>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Button as={Link} href="/s/search" variant="secondary" label={t('search')} />
          {view.unread > 0 ? (
            <Badge variant="error" label={t('unread', {count: view.unread})} />
          ) : null}
        </HStack>
      </HStack>

      {/* --- Live exam and readiness ---------------------------------- */}
      <div className={styles.grid3}>
        {liveExam ? (
          <section className={`${styles.hero} ${styles.wide}`}>
            <HStack gap={5} vAlign="center" hAlign="between" wrap="wrap">
              <Stack gap={2}>
                <HStack gap={2}>
                  <Badge
                    variant={liveExam.open ? 'error' : 'warning'}
                    label={liveExam.open ? t('liveNow') : t('liveToday')}
                  />
                </HStack>
                <Heading level={2} color="inherit">
                  {liveExam.title}
                </Heading>
                <span className={styles.heroMuted}>
                  {t('liveMeta', {
                    at: liveExam.scheduledAt,
                    marks: liveExam.totalMarks,
                    minutes: liveExam.durationMin ?? 0,
                  })}
                </span>
              </Stack>
              <Stack className={styles.onDark}>
                <Button
                  as={Link}
                  href={`/s/live/${liveExam.code}`}
                  variant="primary"
                  label={t('openLobby')}
                  isDisabled={!liveExam.open}
                />
              </Stack>
            </HStack>
          </section>
        ) : null}

        <Card padding={5}>
          <HStack gap={4} vAlign="center">
            <Ring value={view.readiness} label={t('readinessLabel', {value: view.readiness})} />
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
          </HStack>
        </Card>

        {/*
         * Without a live exam the row would be one ring card stretched across
         * the page. These two are what the phone design puts beside it
         * (design/StudentHomeMobile.dc.html), and they belong on the first
         * row anyway: how ready, how they score, how much they have done.
         */}
        {liveExam ? null : (
          <>
            <Card padding={5}>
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
            </Card>
            <Card padding={5}>
              <Stack gap={1}>
                <span className={styles.kpiLabel}>{t('testsTaken')}</span>
                <span className={styles.kpiValue}>{view.testsTaken}</span>
                <Text type="supporting" color="secondary">
                  {t('testsNote', {mocks: view.fullMockCount})}
                </Text>
              </Stack>
            </Card>
          </>
        )}
      </div>

      {/* --- Continue, series, weak ----------------------------------- */}
      <div className={styles.grid3}>
        {continueLearning ? (
          <Card padding={5}>
            <Stack gap={3}>
              <span className={styles.kpiLabel}>{t('continue')}</span>
              <Heading level={3}>{continueLearning.chapterName}</Heading>
              <Text color="secondary">
                {continueLearning.conceptName
                  ? t('continueNext', {concept: continueLearning.conceptName})
                  : t('continueDone')}
              </Text>
              <BarRow
                label={t('conceptsDone', {
                  done: continueLearning.done,
                  total: continueLearning.total,
                })}
                value={
                  continueLearning.total > 0 ? continueLearning.done / continueLearning.total : 0
                }
              />
              <AstryxLink href={`/s/syllabus/${continueLearning.chapterCode}`}>
                {t('resume')}
              </AstryxLink>
            </Stack>
          </Card>
        ) : null}

        {series ? (
          <Card padding={5}>
            <Stack gap={3}>
              <span className={styles.kpiLabel}>{t('series')}</span>
              <Heading level={3}>
                {/* The paper they can sit now, by its own number in the series
                    — never "done + 1", which reads "Paper 9 of 8" once a
                    student has finished. */}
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
                  <AstryxLink href="/s/practice?tab=series">{t('startPaper')}</AstryxLink>
                ) : (
                  <Text type="supporting" color="secondary">
                    {t('seriesNoneOpen')}
                  </Text>
                )}
              </div>
            </Stack>
          </Card>
        ) : null}

        <Card padding={5}>
          <Stack gap={3}>
            <span className={styles.kpiLabel}>{t('weak')}</span>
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
      </div>

      {/* --- Syllabus progress and recent results --------------------- */}
      <div className={styles.grid2}>
        <Card padding={5}>
          <Stack gap={4}>
            <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={3}>{t('syllabusProgress')}</Heading>
              <Text type="supporting" color="secondary">
                {t('boardMarksPerChapter')}
              </Text>
            </HStack>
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

        <Card padding={5}>
          <Stack gap={3}>
            <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={3}>{t('recentResults')}</Heading>
              <AstryxLink href="/s/progress">{t('allResults')}</AstryxLink>
            </HStack>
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
          </Stack>
        </Card>
      </div>
    </Stack>
  );
}

function deltaClass(delta: number | null): string | undefined {
  if (delta === null || delta === 0) return styles.muted;
  return delta > 0 ? styles.good : styles.bad;
}
