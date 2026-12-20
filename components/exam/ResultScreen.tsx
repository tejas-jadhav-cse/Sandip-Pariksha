import {getFormatter, getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {BackLink} from '@/components/layout/BackLink';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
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
import type {ExamResultView} from '@/lib/attempts/exam';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';

/**
 * The result, straight after submitting (spec §12.2), on the Astryx
 * detail-page / dashboard-scorecard templates (D-137).
 *
 * The scorecard says what the machine has already marked, what is still with
 * a teacher, and the total — three tiles, because one score out of 80 would
 * be a lie for the next day or two: Q7 and Q8 are twenty of those marks and a
 * person has to read them (spec §1).
 *
 * A paper that ended without the student pressing Submit — the clock, the
 * warning limit, a teacher ending the exam or removing them — says so at the
 * top, and that their answers so far went in.
 *
 * A server component: there is nothing interactive here, and the numbers are
 * the ones the database already holds.
 */

export async function ResultScreen({result}: {result: ExamResultView}) {
  const t = await getTranslations('exam');
  const back = await getTranslations('back');
  const format = await getFormatter();

  const backHref = result.isLive ? '/s/live' : '/s/tests';
  const hasManual = result.manualPossible > 0;

  return (
    <PageFrame
      before={
        // The page's real parent (D-127). The wrapper keeps the test hook the
        // shared back button carried.
        <BackLink href={backHref} label={result.isLive ? back('liveExam') : back('tests')} />
      }
      title={t('resultTitle')}
      subtitle={t('resultEyebrow', {
        // The paper's own title already names the stream — "Mock test · XII
        // Science" — so printing it again read "XII Science · XII Science".
        // It is added only when the title has not said it.
        title: result.title.includes(result.stream)
          ? result.title
          : `${result.title} · ${result.stream}`,
        at: result.submittedAt
          ? format.dateTime(new Date(result.submittedAt), {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })
          : '',
      })}
      actions={
        <>
          <Button
            href={
              result.weakestChapter
                ? `/s/practice/session?chapter=${encodeURIComponent(result.weakestChapter.code)}`
                : '/s/practice'
            }
            variant="secondary"
            label={
              result.weakestChapter
                ? t('practiseChapter', {chapter: result.weakestChapter.name})
                : t('practiseWeak')
            }
          />
          <Button
            href={`/s/review/${result.attemptId}`}
            variant={result.reviewReleased ? 'primary' : 'secondary'}
            label={result.reviewReleased ? t('reviewAnswers') : t('reviewOwnAnswers')}
          />
        </>
      }
    >
      {result.ending ? (
        <Banner
          status={result.ending === 'TIMER' || result.ending === 'FACULTY_END' ? 'info' : 'warning'}
          collapsible={false}
          title={t(`ending.${result.ending}`, {count: result.warnings})}
          description={t('endingSaved')}
        />
      ) : null}

      {result.reviewHeld ? (
        <Banner
          status="info"
          collapsible={false}
          title={
            result.reviewHeld === 'afterExam' ? t('reviewHeldAfterExam') : t('reviewHeldTeacher')
          }
        />
      ) : null}

      {/* --- The scorecard: the tiles come in turn (D-156) --------------- */}
      <div className="motion-stagger-inner">
        <Grid columns={{minWidth: 200, max: hasManual ? 5 : 4}} gap={4}>
          <StatTile
            label={t('autoChecked')}
            value={result.autoMarks}
            unit={`/ ${result.autoPossible}`}
          />

          {hasManual ? (
            <StatTile
              label={t('manualLabel')}
              value={result.manualPending ? t('awaitingCheckShort') : (result.manualMarks ?? '—')}
              unit={result.manualPending ? undefined : `/ ${result.manualPossible}`}
              hint={
                result.manualPending ? t('manualHint', {marks: result.manualPossible}) : undefined
              }
            />
          ) : null}

          {hasManual ? (
            <StatTile
              label={t('totalLabel')}
              value={result.manualPending ? '—' : (result.scoreTotal ?? '—')}
              unit={`/ ${result.totalMarks}`}
              hint={
                result.manualPending ? t('totalAppearsHere', {total: result.totalMarks}) : undefined
              }
            />
          ) : null}

          <StatTile
            label={t('timeUsedLabel')}
            value={
              result.durationMin === null
                ? t('minutes', {minutes: result.minutesUsed})
                : result.minutesUsed
            }
            unit={
              result.durationMin === null
                ? undefined
                : `/ ${t('minutes', {minutes: result.durationMin})}`
            }
            hint={result.durationMin === null ? t('untimed') : undefined}
          />

          <StatTile
            label={t('integrityTitle')}
            value={
              result.warnings > 0
                ? t('warningsRecorded', {count: result.warnings})
                : t('noWarnings')
            }
            hint={result.events.length > 0 ? t('teacherCanSee') : undefined}
          />
        </Grid>
      </div>

      <Grid columns={{minWidth: 360, max: 2}} gap={6}>
        {/* --- By section ------------------------------------------------- */}
        <PageSection title={t('bySection')}>
          <Card padding={2}>
            <Table density="compact" dividers="rows">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{t('section')}</TableHeaderCell>
                  <TableHeaderCell>{t('attempted')}</TableHeaderCell>
                  <TableHeaderCell>
                    <HStack hAlign="end">{t('marksColumn')}</HStack>
                  </TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.sections.map((section) => (
                  <TableRow key={section.code}>
                    <TableCell>
                      <Text>
                        {section.code} {t(`sectionName.${section.code}`)}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text color="secondary" hasTabularNumbers>
                        {section.attempted} / {section.shown}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <HStack hAlign="end">
                        {section.marks === null ? (
                          <Badge variant="warning" label={t('awaitingCheck')} />
                        ) : (
                          <Text weight="semibold" hasTabularNumbers>
                            {section.marks} / {section.possible}
                          </Text>
                        )}
                      </HStack>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </PageSection>

        {/* --- By chapter (Q1–Q6) ----------------------------------------- */}
        <PageSection title={t('byChapter')}>
          <Card padding={5}>
            <VStack gap={4}>
              {result.chapters.map((chapter) => {
                const percent =
                  chapter.possible > 0 ? Math.round((chapter.marks / chapter.possible) * 100) : 0;
                return (
                  <VStack key={chapter.code} gap={1}>
                    <HStack gap={3} vAlign="center">
                      <StackItem size="fill">
                        <Text>{chapter.name}</Text>
                      </StackItem>
                      <Text weight="semibold" hasTabularNumbers>
                        {chapter.marks} / {chapter.possible}
                      </Text>
                    </HStack>
                    <ProgressBar
                      label={chapter.name}
                      value={percent}
                      variant={percent < 50 ? 'error' : percent < 70 ? 'warning' : 'success'}
                      isLabelHidden
                    />
                  </VStack>
                );
              })}
            </VStack>
          </Card>
        </PageSection>
      </Grid>
    </PageFrame>
  );
}
