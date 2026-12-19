'use client';

import {Fragment, useMemo, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {CircleCheck} from 'lucide-react';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame} from '@/components/layout/PageFrame';
import {type ReviewQuestionView, isMiss} from './review-types';

/**
 * Reading the paper back (spec §12.2), on the Astryx detail-page template
 * (D-137): one section per question, divided.
 *
 * The question, what the student put, what the answer was, and why. Q7 and Q8
 * show the student's own writing and the teacher's mark and note rather than
 * a right answer, because there isn't one — a model answer belongs to the
 * checking screen, not here. Q6 is shown as its pairs.
 *
 * A full paper is ~57 questions, so the page can be narrowed to one section
 * and, once the answers are out, to the ones that lost marks.
 */

const ALL = 'all';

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
  const [section, setSection] = useState<string>(ALL);
  const [missesOnly, setMissesOnly] = useState(false);

  const sections = useMemo(
    () => [...new Set(questions.map((question) => question.section))],
    [questions],
  );
  const released = questions.some(
    (question) => question.verdict !== 'unreleased' && question.verdict !== 'pending',
  );

  const shown = questions.filter(
    (question) =>
      (section === ALL || question.section === section) && (!missesOnly || isMiss(question)),
  );

  return (
    <PageFrame
      width="narrow"
      before={
        // The wrapper keeps the test hook the shared back button carried.
        <BackLink href={`/s/result/${attemptId}`} label={back('result')} />
      }
      title={t('reviewTitle')}
      subtitle={title}
    >
      <HStack gap={4} vAlign="end" wrap="wrap">
        <Selector
          label={t('reviewSection')}
          value={section}
          onChange={(value) => setSection(value ?? ALL)}
          options={[
            {value: ALL, label: t('reviewAllSections')},
            ...sections.map((code) => ({
              value: code,
              label: `${code} · ${t(`sectionName.${code}`)}`,
            })),
          ]}
          width={280}
        />
        {released ? (
          <Switch label={t('reviewMissesOnly')} value={missesOnly} onChange={setMissesOnly} />
        ) : null}
      </HStack>

      {shown.length === 0 ? (
        <EmptyState
          icon={<CircleCheck size={32} aria-hidden="true" />}
          title={t('reviewNothingMissed')}
          isCompact
        />
      ) : (
        shown.map((question, index) => (
          <Fragment key={question.questionId}>
            {index > 0 ? <Divider /> : null}
            <VStack as="section" gap={3} aria-label={question.label}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Text type="label" color="secondary">
                  {question.label}
                </Text>
                <Verdict question={question} />
              </HStack>

              <Text type="large">{question.body}</Text>

              {question.pairs ? (
                <Pairs pairs={question.pairs} />
              ) : (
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

                  {question.remark ? (
                    <MetadataListItem label={t('teacherRemark')}>
                      <Lines text={question.remark} />
                    </MetadataListItem>
                  ) : null}
                </MetadataList>
              )}

              {question.explanation ? <Text color="secondary">{question.explanation}</Text> : null}
            </VStack>
          </Fragment>
        ))
      )}
    </PageFrame>
  );
}

/** Marked, waiting for a teacher, not out yet, or left out by the board's rules. */
function Verdict({question}: {question: ReviewQuestionView}) {
  const t = useTranslations('exam');
  const marks = t('marksOf', {marks: question.marksAwarded ?? 0, total: question.marks});

  if (question.notCounted) return <Badge variant="neutral" label={t('notCounted')} />;
  switch (question.verdict) {
    case 'pending':
      return <Badge variant="warning" label={t('awaitingCheck')} />;
    case 'unreleased':
      return <Badge variant="neutral" label={t('notReleasedYet')} />;
    case 'checked':
      return <Badge variant="info" label={marks} />;
    case 'correct':
      return <Badge variant="success" label={marks} />;
    case 'partial':
      return <Badge variant="warning" label={marks} />;
    default:
      return <Badge variant="error" label={marks} />;
  }
}

/** Q6, pair by pair: left item, what was matched, and the right match. */
function Pairs({pairs}: {pairs: NonNullable<ReviewQuestionView['pairs']>}) {
  const t = useTranslations('exam');
  const anyReleased = pairs.some((pair) => pair.correct !== null);
  return (
    <Table density="compact" dividers="rows">
      <TableHeader>
        <TableRow>
          <TableHeaderCell>{t('pairLeft')}</TableHeaderCell>
          <TableHeaderCell>{t('pairYours')}</TableHeaderCell>
          {anyReleased ? <TableHeaderCell>{t('pairRight')}</TableHeaderCell> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {pairs.map((pair) => (
          <TableRow key={pair.left}>
            <TableCell>
              <Text weight="semibold">{pair.left}</Text>
            </TableCell>
            <TableCell>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Text color={pair.given ? 'primary' : 'secondary'}>
                  {pair.given ?? t('leftBlank')}
                </Text>
                {pair.isCorrect === null ? null : (
                  <Badge
                    variant={pair.isCorrect ? 'success' : 'error'}
                    label={pair.isCorrect ? t('pairCorrect') : t('pairWrong')}
                  />
                )}
              </HStack>
            </TableCell>
            {anyReleased ? (
              <TableCell>
                <Text>{pair.correct ?? ''}</Text>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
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
