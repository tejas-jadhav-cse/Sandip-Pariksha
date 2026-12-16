import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import type {ExamResultView} from '@/lib/attempts/exam';
import {BackButton} from '@/components/shell/BackButton';
import styles from './Result.module.css';

/**
 * The result, straight after submitting (design/ExamResult.dc.html, spec §12.2).
 *
 * The hero says two things at once on purpose: what the machine has already
 * marked, and what is still with a teacher. A single score out of 80 would be
 * a lie for the next day or two — Q7 and Q8 are twenty of those marks and a
 * person has to read them (spec §1).
 *
 * A server component: there is nothing interactive here, and the numbers are
 * the ones the database already holds.
 */

export async function ResultScreen({result}: {result: ExamResultView}) {
  const t = await getTranslations('exam');
  const back = await getTranslations('back');

  const chapterColour = (percent: number): string =>
    percent < 50
      ? 'var(--color-error)'
      : percent < 70
        ? 'var(--color-warning)'
        : 'var(--color-success)';

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Text color="secondary">
          {t('resultEyebrow', {
            // The paper's own title already names the stream — "Mock test ·
            // XII Science" — so printing it again read "XII Science · XII
            // Science". It is added only when the title has not said it.
            title: result.title.includes(result.stream)
              ? result.title
              : `${result.title} · ${result.stream}`,
            at: result.submittedAt
              ? new Date(result.submittedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '',
          })}
        </Text>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <BackButton
            href={result.isLive ? '/s/live' : '/s/tests'}
            label={result.isLive ? back('liveExam') : back('tests')}
          />
          <Heading level={1}>{t('resultTitle')}</Heading>
        </HStack>
      </Stack>

      <div className={styles.heroRow}>
        <Card padding={6} className={styles.hero}>
          <div className={styles.heroInner}>
            <Stack gap={1}>
              <Text type="supporting" weight="semibold" className={styles.heroLabel}>
                {t('autoChecked')}
              </Text>
              <div className={styles.bigScore}>
                {result.autoMarks}
                <span className={styles.outOf}> / {result.autoPossible}</span>
              </div>
            </Stack>

            {result.manualPossible > 0 ? (
              <>
                <div className={styles.heroRule} aria-hidden="true" />
                <Stack gap={2}>
                  <Text type="supporting" weight="semibold" className={styles.heroLabel}>
                    {t('manualLabel', {marks: result.manualPossible})}
                  </Text>
                  {result.manualPending ? (
                    <>
                      <HStack>
                        <Badge variant="warning" label={t('awaitingCheck')} />
                      </HStack>
                      <Text type="supporting" className={styles.heroLabel}>
                        {t('totalAppearsHere', {total: result.totalMarks})}
                      </Text>
                    </>
                  ) : (
                    <div className={styles.bigScore}>
                      {result.scoreTotal}
                      <span className={styles.outOf}> / {result.totalMarks}</span>
                    </div>
                  )}
                </Stack>
              </>
            ) : null}
          </div>
        </Card>

        <Card padding={5}>
          <Stack gap={2}>
            <Text type="supporting" color="secondary" weight="semibold">
              {t('integrityTitle')}
            </Text>
            <HStack gap={2} vAlign="center">
              <span
                className={styles.dot}
                style={{
                  background: result.warnings > 0 ? 'var(--color-warning)' : 'var(--color-success)',
                }}
                aria-hidden="true"
              />
              <Text weight="semibold">
                {result.warnings > 0
                  ? t('warningsRecorded', {count: result.warnings})
                  : t('noWarnings')}
              </Text>
            </HStack>
            {result.events.length > 0 ? (
              <Text color="secondary" type="supporting">
                {t('teacherCanSee')}
              </Text>
            ) : null}
            <Text type="supporting" color="secondary" className={styles.timeUsed}>
              {result.durationMin === null
                ? t('timeUsedUntimed', {minutes: result.minutesUsed})
                : t('timeUsed', {minutes: result.minutesUsed, of: result.durationMin})}
            </Text>
          </Stack>
        </Card>
      </div>

      <div className={styles.twoUp}>
        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('bySection')}</Heading>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>
                    <Text type="supporting" color="secondary" weight="semibold">
                      {t('section')}
                    </Text>
                  </th>
                  <th>
                    <Text type="supporting" color="secondary" weight="semibold">
                      {t('attempted')}
                    </Text>
                  </th>
                  <th className={styles.right}>
                    <Text type="supporting" color="secondary" weight="semibold">
                      {t('marksColumn')}
                    </Text>
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.sections.map((section) => (
                  <tr key={section.code}>
                    <td>
                      <Text type="supporting">
                        {section.code} {section.name}
                      </Text>
                    </td>
                    <td>
                      <Text type="supporting" color="secondary">
                        {section.attempted} / {section.shown}
                      </Text>
                    </td>
                    <td className={styles.right}>
                      <Text
                        type="supporting"
                        weight="semibold"
                        color={section.marks === null ? 'secondary' : 'primary'}
                      >
                        {section.marks === null
                          ? t('awaitingCheck')
                          : `${section.marks} / ${section.possible}`}
                      </Text>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Stack>
        </Card>

        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('byChapter')}</Heading>
            {result.chapters.map((chapter) => {
              const percent =
                chapter.possible > 0 ? Math.round((chapter.marks / chapter.possible) * 100) : 0;
              return (
                <div key={chapter.code} className={styles.chapterRow}>
                  <Text type="supporting">{chapter.name}</Text>
                  <div className={styles.barTrack}>
                    <div
                      className={styles.barFill}
                      style={{width: `${percent}%`, background: chapterColour(percent)}}
                    />
                  </div>
                  <Text type="supporting" weight="semibold" className={styles.right}>
                    {chapter.marks} / {chapter.possible}
                  </Text>
                </div>
              );
            })}

            <HStack gap={2} wrap="wrap">
              {result.reviewReleased ? (
                <Button
                  as={Link}
                  href={`/s/review/${result.attemptId}`}
                  variant="primary"
                  label={t('reviewAnswers')}
                />
              ) : null}
              <Button as={Link} href="/s/practice" variant="secondary" label={t('practiseWeak')} />
            </HStack>
          </Stack>
        </Card>
      </div>
    </Stack>
  );
}
