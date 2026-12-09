import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {getTranslations} from 'next-intl/server';
import styles from './SyllabusIndex.module.css';
import type {ChapterCardView} from './student-types';

/**
 * The syllabus a student starts from (spec §12.2).
 *
 * One card per chapter, carrying the two numbers that decide what to revise
 * first: what the board gives it, and how much of it they have got right. A
 * chapter whose notes are not up yet says so rather than opening onto an empty
 * page — faculty upload through the year, and a student should know the
 * difference between "not uploaded" and "nothing here".
 */
export async function SyllabusIndex({
  chapters,
  streamName,
  versionLabel,
}: {
  chapters: ChapterCardView[];
  streamName: string;
  versionLabel: string;
}) {
  const t = await getTranslations('syllabus');

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={0}>
        <Heading level={1}>{t('indexTitle')}</Heading>
        <Text color="secondary">
          {t('indexSubtitle', {stream: streamName, version: versionLabel})}
        </Text>
      </Stack>

      {chapters.length === 0 ? (
        <Card padding={6}>
          <Stack gap={2}>
            <Heading level={3}>{t('noChaptersTitle')}</Heading>
            <Text color="secondary">{t('noChaptersBody')}</Text>
          </Stack>
        </Card>
      ) : (
        <Stack className={styles.cards}>
          {chapters.map((chapter) => (
            <Card key={chapter.code} padding={5}>
              <Stack gap={3}>
                <HStack justify="between" vAlign="start" gap={2}>
                  <Heading level={2}>
                    {t('chapterHeading', {number: chapter.number, name: chapter.name})}
                  </Heading>
                  {chapter.boardMarks > 0 ? (
                    <Badge variant="neutral" label={t('marksShort', {marks: chapter.boardMarks})} />
                  ) : null}
                </HStack>

                <Text color="secondary" type="supporting">
                  {t('chapterCardMeta', {
                    concepts: chapter.conceptCount,
                    ready: chapter.contentReady,
                    total: chapter.contentTotal,
                  })}
                </Text>

                <Stack as="span" className={styles.bar}>
                  <Stack
                    as="span"
                    className={styles.barFill}
                    style={{
                      width: `${
                        chapter.conceptCount === 0
                          ? 0
                          : Math.round((chapter.doneCount / chapter.conceptCount) * 100)
                      }%`,
                    }}
                  />
                </Stack>

                <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
                  <Text color="secondary" type="supporting">
                    {t('doneOf', {done: chapter.doneCount, total: chapter.conceptCount})}
                  </Text>
                  <Button
                    variant="secondary"
                    href={`/s/syllabus/${chapter.code}`}
                    label={t('openChapter')}
                  />
                </HStack>
              </Stack>
            </Card>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
