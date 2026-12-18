'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {HStack, Stack, StackItem} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {OPTION_LETTERS} from '@/lib/questions/definition';
import type {QuestionTypeCode} from './types';

/**
 * A question as the student will meet it (spec §10.1).
 *
 * The editor shows this beside the fields, because the thing a teacher gets
 * wrong is never the form — it is what the question turns into. A Q4 with four
 * options instead of five, a fill-in-the-blank with no blank in it, a match
 * pair whose right item repeats the left: all obvious here and invisible in a
 * row of cells.
 *
 * Inert on purpose: the controls are disabled, because this is a picture of a
 * question, not a question. The correct answer is marked, which the student's
 * own screen would never do — this is the faculty's copy.
 */

export interface PreviewQuestion {
  type: QuestionTypeCode;
  body: string;
  options: string[];
  distractors: string[];
  /** FIB/MATCH: the text. TF: "true"/"false". MCQ: letters, as typed. */
  answerKey: string;
  modelAnswer: string;
  marks: number | null;
  codeLanguage: string | null;
}

export function QuestionPreview({question}: {question: PreviewQuestion}) {
  const t = useTranslations('questions');
  const correct = correctIndexes(question.answerKey);

  return (
    <Card variant="muted" padding={4}>
      <Stack gap={3}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Badge variant="neutral" label={t(`type.${question.type}`)} />
          {question.marks !== null ? (
            <Text color="secondary" type="supporting">
              {t('marksEach', {marks: question.marks})}
            </Text>
          ) : null}
        </HStack>

        <Text size="lg" weight="semibold">
          {question.body || t('previewEmptyBody')}
        </Text>

        {imageNames(question.body).map((name) => (
          <Text key={name} color="secondary" type="supporting">
            {t('previewImage', {name})}
          </Text>
        ))}

        <Answer question={question} correct={correct} />
      </Stack>
    </Card>
  );
}

function Answer({question, correct}: {question: PreviewQuestion; correct: number[]}) {
  const t = useTranslations('questions');

  switch (question.type) {
    case 'FIB':
      return (
        <Stack gap={2}>
          <TextInput
            label={t('previewYourAnswer')}
            value=""
            isReadOnly
            placeholder={t('previewBlank')}
            width="100%"
          />
          <Text color="secondary" type="supporting">
            {t('previewKey', {answer: question.answerKey || '—'})}
          </Text>
        </Stack>
      );

    case 'TF':
      return (
        <RadioList
          label={t('previewYourAnswer')}
          isLabelHidden
          value={question.answerKey.toLowerCase() === 'true' ? 'true' : 'false'}
          onChange={() => undefined}
          isDisabled
        >
          <RadioListItem value="true" label={t('true')} />
          <RadioListItem value="false" label={t('false')} />
        </RadioList>
      );

    case 'MCQ1':
      return (
        <RadioList
          label={t('previewYourAnswer')}
          isLabelHidden
          value={String(correct[0] ?? -1)}
          onChange={() => undefined}
          isDisabled
        >
          {question.options.map((option, index) => (
            <RadioListItem
              key={index}
              value={String(index)}
              label={`${OPTION_LETTERS[index] ?? '?'}. ${option}`}
            />
          ))}
        </RadioList>
      );

    case 'MCQ2':
    case 'MCQ3':
      return (
        <Stack gap={2}>
          <Text color="secondary" type="supporting">
            {t('previewSelectExactly', {count: question.type === 'MCQ2' ? 2 : 3})}
          </Text>
          {question.options.map((option, index) => (
            <CheckboxInput
              key={index}
              label={`${OPTION_LETTERS[index] ?? '?'}. ${option}`}
              value={correct.includes(index)}
              onChange={() => undefined}
              isDisabled
            />
          ))}
        </Stack>
      );

    case 'MATCH':
      return (
        <Stack gap={2}>
          <HStack gap={3} vAlign="start" wrap="wrap">
            <StackItem size="fill">
              <Stack gap={1}>
                <Text weight="semibold" type="supporting" display="block">
                  {t('matchLeft')}
                </Text>
                <Text>{question.body || '—'}</Text>
              </Stack>
            </StackItem>
            <StackItem size="fill">
              <Stack gap={1}>
                <Text weight="semibold" type="supporting" display="block">
                  {t('matchRight')}
                </Text>
                <Text>{question.answerKey || '—'}</Text>
                {question.distractors.map((item) => (
                  <Text key={item} color="secondary">
                    {item}
                  </Text>
                ))}
              </Stack>
            </StackItem>
          </HStack>
          <Text color="secondary" type="supporting">
            {t('previewPairNote')}
          </Text>
        </Stack>
      );

    case 'SHORT':
    case 'CODE':
      return (
        <Stack gap={2}>
          <TextArea
            label={t('previewYourAnswer')}
            value=""
            isReadOnly
            rows={3}
            placeholder={
              question.type === 'CODE'
                ? t('previewCodeBox', {language: question.codeLanguage ?? 'HTML'})
                : t('previewShortBox')
            }
            width="100%"
          />
          <Text color="secondary" type="supporting">
            {t('previewCheckedByHand')}
          </Text>
          {question.modelAnswer ? (
            <Text type={question.type === 'CODE' ? 'code' : undefined} color="secondary">
              {question.modelAnswer}
            </Text>
          ) : null}
        </Stack>
      );

    default:
      return null;
  }
}

/** "A,C" → [0, 2]. Anything that is not a letter is ignored. */
function correctIndexes(answerKey: string): number[] {
  return [
    ...new Set(
      answerKey
        .toUpperCase()
        .split(/[^A-Z]+/)
        .filter((letter) => letter !== '')
        .map((letter) => letter.charCodeAt(0) - 65),
    ),
  ].filter((index) => index >= 0 && index < OPTION_LETTERS.length);
}

function imageNames(body: string): string[] {
  return [...body.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)]
    .map((match) => match[1])
    .filter((name): name is string => Boolean(name));
}
