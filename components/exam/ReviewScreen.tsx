'use client';

import {Fragment} from 'react';
import {BackLink} from '@/components/layout/BackLink';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Divider} from '@astryxdesign/core/Divider';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {PageFrame} from '@/components/layout/PageFrame';
import type {ReviewQuestionView} from './review-types';

/**
 * Reading the paper back, after it has been marked (spec §12.2), on the
 * Astryx detail-page template (D-137): one section per question, divided.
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
  /** The result this review belongs to, which is its back link (D-127). */
  attemptId: string;
}) {
  const t = useTranslations('exam');
  const back = useTranslations('back');

  const backHref = `/s/result/${attemptId}`;

  return (
    <PageFrame
      width="narrow"
      before={
        // The wrapper keeps the test hook the shared back button carried.
        <BackLink href={backHref} label={back('result')} />
      }
      title={t('reviewTitle')}
      subtitle={title}
    >
      {questions.map((question, index) => (
        <Fragment key={question.questionId}>
          {index > 0 ? <Divider /> : null}
          <VStack as="section" gap={3}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Text type="label" color="secondary">
                {question.section}
              </Text>
              <Verdict question={question} />
            </HStack>

            <Text type="large">{question.body}</Text>

            <MetadataList label={{position: 'top'}}>
              <MetadataListItem label={t('yourAnswerLabel')}>
                {question.given && question.isCode ? (
                  <CodeBlock
                    code={question.given}
                    hasLineNumbers
                    hasLanguageLabel={false}
                    hasCopyButton={false}
                    isWrapped
                    width="100%"
                    size="sm"
                  />
                ) : question.given ? (
                  <Lines text={question.given} />
                ) : (
                  <Text color="secondary">{t('leftBlank')}</Text>
                )}
              </MetadataListItem>

              {question.correct ? (
                <MetadataListItem label={t('correctAnswerLabel')}>
                  <Text>{question.correct}</Text>
                </MetadataListItem>
              ) : null}
            </MetadataList>

            {question.explanation ? <Text color="secondary">{question.explanation}</Text> : null}
          </VStack>
        </Fragment>
      ))}
    </PageFrame>
  );
}

/** Marked, waiting for a teacher, or left out by the board's own rules. */
function Verdict({question}: {question: ReviewQuestionView}) {
  const t = useTranslations('exam');

  if (question.notCounted) return <Badge variant="neutral" label={t('notCounted')} />;
  if (question.verdict === 'pending') {
    return <Badge variant="warning" label={t('awaitingCheck')} />;
  }
  return (
    <Badge
      variant={question.verdict === 'correct' ? 'success' : 'error'}
      label={t('marksOf', {marks: question.marksAwarded ?? 0, total: question.marks})}
    />
  );
}

/** A Q7 answer keeps the lines the student broke it into. */
function Lines({text}: {text: string}) {
  const lines = text.split('\n');
  return (
    <VStack gap={0}>
      {lines.map((line, index) => (
        <Text key={index} display="block">
          {line || '\u00a0'}
        </Text>
      ))}
    </VStack>
  );
}
