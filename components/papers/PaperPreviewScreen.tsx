'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import type {PaperPreviewView} from '@/lib/papers/service';
import {KindBadge} from './PapersScreen';
import {BackButton} from '@/components/shell/BackButton';
import styles from './Papers.module.css';

/**
 * A model paper or PYQ as the teacher checks it before publishing (D-126):
 * every section in board order, every question with its answer underneath.
 * Read-only; the details are edited from the list.
 */
export function PaperPreviewScreen({paper}: {paper: PaperPreviewView}) {
  const t = useTranslations('papers');
  const back = useTranslations('back');

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={2}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <BackButton href={`/f/papers?course=${paper.courseId}`} label={back('papers')} />
          <Heading level={1}>{paper.title}</Heading>
        </HStack>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <KindBadge paper={paper} />
          <Badge
            variant={paper.status === 'PUBLISHED' ? 'green' : 'neutral'}
            label={t(`status.${paper.status}`)}
          />
          <Text color="secondary">
            {t('previewMeta', {marks: paper.totalMarks, minutes: paper.durationMin ?? 0})}
          </Text>
          {paper.hasPdf ? (
            <Button
              href={`/api/papers/${paper.id}/pdf`}
              variant="ghost"
              size="sm"
              label={t('downloadPdf')}
            />
          ) : null}
        </HStack>
      </Stack>

      {paper.sections.map((section) => (
        <Card key={section.code} padding={5} className={styles.section}>
          <Stack gap={4}>
            <Heading level={2}>{t(`section.${section.code}`)}</Heading>
            {section.questions.map((question, index) => (
              <Stack key={question.id} gap={2}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Text weight="semibold">
                    {section.code}.{index + 1}
                  </Text>
                  <Text type="supporting" color="secondary">
                    {t('questionMeta', {marks: question.marks, concept: question.conceptCode})}
                  </Text>
                </HStack>
                {question.type === 'CODE' ? (
                  <pre className={styles.code}>{question.body}</pre>
                ) : (
                  <Text>{question.body}</Text>
                )}
                {question.options.length > 0 ? (
                  <ol className={styles.options} type="A">
                    {question.options.map((option) => (
                      <li key={option}>
                        <Text>{option}</Text>
                      </li>
                    ))}
                  </ol>
                ) : null}
                <Text className={styles.answer}>{t('answer', {answer: question.answer})}</Text>
              </Stack>
            ))}
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}
