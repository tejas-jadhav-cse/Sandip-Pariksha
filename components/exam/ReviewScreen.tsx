'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BackButton} from '@/components/shell/BackButton';
import styles from './Result.module.css';
import type {ReviewQuestionView} from './review-types';

/**
 * Reading the paper back, after it has been marked (spec §12.2).
 *
 * The question, what the student put, what the answer was, and why. Q7 and Q8
 * show the student's own writing and the teacher's mark rather than a right
 * answer, because there isn't one — a model answer belongs to the checking
 * screen, not here.
 */

export function ReviewScreen({
  title,
  questions,
  attemptId,
}: {
  title: string;
  questions: ReviewQuestionView[];
  /** The result this review belongs to, which is its back button (D-127). */
  attemptId: string;
}) {
  const t = useTranslations('exam');
  const back = useTranslations('back');

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <BackButton href={`/s/result/${attemptId}`} label={back('result')} />
          <Heading level={1}>{t('reviewTitle')}</Heading>
        </HStack>
        <Text color="secondary">{title}</Text>
      </Stack>

      <Stack gap={4}>
        {questions.map((question) => (
          <Card key={question.questionId} padding={5}>
            <Stack gap={3} className={toneOf(question)}>
              <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Badge variant="neutral" label={question.section} />
                  {question.notCounted ? (
                    <Badge variant="neutral" label={t('notCounted')} />
                  ) : question.verdict === 'pending' ? (
                    <Badge variant="warning" label={t('awaitingCheck')} />
                  ) : (
                    <Badge
                      variant={question.verdict === 'correct' ? 'success' : 'error'}
                      label={t('marksOf', {
                        marks: question.marksAwarded ?? 0,
                        total: question.marks,
                      })}
                    />
                  )}
                </HStack>
              </HStack>

              <Text size="lg">{question.body}</Text>

              <Stack gap={1}>
                <Text type="supporting" color="secondary" weight="semibold">
                  {t('yourAnswerLabel')}
                </Text>
                <div className={`${styles.answerBox} ${question.isCode ? styles.answerCode : ''}`}>
                  <Text type={question.isCode ? 'code' : 'body'}>
                    {question.given || t('leftBlank')}
                  </Text>
                </div>
              </Stack>

              {question.correct ? (
                <Stack gap={1}>
                  <Text type="supporting" color="secondary" weight="semibold">
                    {t('correctAnswerLabel')}
                  </Text>
                  <Text>{question.correct}</Text>
                </Stack>
              ) : null}

              {question.explanation ? <Text color="secondary">{question.explanation}</Text> : null}
            </Stack>
          </Card>
        ))}
      </Stack>
    </Stack>
  );
}

function toneOf(question: ReviewQuestionView): string {
  const tone =
    question.verdict === 'pending'
      ? styles.reviewPending
      : question.verdict === 'correct'
        ? styles.reviewCorrect
        : styles.reviewWrong;
  return `${styles.reviewQuestion} ${tone}`;
}
