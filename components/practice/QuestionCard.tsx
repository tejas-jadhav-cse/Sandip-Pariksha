'use client';

import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import styles from './Practice.module.css';
import type {Draft, RunnerQuestion} from './types';

/**
 * One question, as a student answers it (design/StudentChapter.dc.html).
 *
 * Two states, and they are deliberately different controls. While the question
 * is open it is a real Astryx input — radio list, checkboxes, a text box — so
 * it is keyboard-usable and labelled. Once it has been answered it stops being
 * a control at all and becomes a marked-up reading of what happened: the right
 * option outlined in green, a wrong choice in red, the explanation underneath.
 *
 * Nothing on this screen knows the answer until the server has said so. The
 * `result` prop is the browser's own check of that one question (v2 §4).
 */

export function QuestionCard({
  question,
  draft,
  onDraft,
  isBusy,
}: {
  question: RunnerQuestion;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  isBusy: boolean;
}) {
  const t = useTranslations('practice');
  const result = question.result;

  return (
    <Stack gap={3}>
      {question.type === 'MATCH' ? null : <Text size="lg">{question.body}</Text>}

      {result ? (
        <Marked question={question} draft={draft} />
      ) : (
        <Live question={question} draft={draft} onDraft={onDraft} isBusy={isBusy} />
      )}

      {result ? (
        <Banner
          status={result.isCorrect ? 'success' : 'error'}
          collapsible={false}
          title={
            result.isCorrect
              ? t('correct')
              : t('notQuite', {answer: wordedAnswer(question, t) || '—'})
          }
          description={result.explanation ?? undefined}
        />
      ) : null}
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// While it is open
// ---------------------------------------------------------------------------

function Live({
  question,
  draft,
  onDraft,
  isBusy,
}: {
  question: RunnerQuestion;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  isBusy: boolean;
}) {
  const t = useTranslations('practice');
  const options = question.options ?? [];

  switch (question.type) {
    case 'FIB':
      return (
        <TextInput
          label={t('yourAnswer')}
          value={draft.kind === 'text' ? draft.value : ''}
          onChange={(value: string) => onDraft({kind: 'text', value})}
          isDisabled={isBusy}
          placeholder={t('typeTheAnswer')}
          width="100%"
        />
      );

    case 'TF':
      return (
        <RadioList
          label={t('yourAnswer')}
          isLabelHidden
          value={draft.kind === 'bool' && draft.value !== null ? String(draft.value) : ''}
          onChange={(value: string) => onDraft({kind: 'bool', value: value === 'true'})}
          isDisabled={isBusy}
        >
          <RadioListItem value="true" label={t('true')} />
          <RadioListItem value="false" label={t('false')} />
        </RadioList>
      );

    case 'MCQ1':
      return (
        <RadioList
          label={t('yourAnswer')}
          isLabelHidden
          value={
            draft.kind === 'choice' && draft.indexes.length > 0 ? String(draft.indexes[0]) : ''
          }
          onChange={(value: string) => onDraft({kind: 'choice', indexes: [Number(value)]})}
          isDisabled={isBusy}
        >
          {options.map((option, index) => (
            <RadioListItem key={index} value={String(index)} label={option} />
          ))}
        </RadioList>
      );

    case 'MCQ2':
    case 'MCQ3': {
      const limit = question.type === 'MCQ2' ? 2 : 3;
      const chosen = draft.kind === 'choice' ? draft.indexes : [];
      return (
        <Stack gap={2}>
          <Text color="secondary" type="supporting">
            {t('selectExactly', {count: limit})}
          </Text>
          <Stack gap={2} className={styles.optionGrid}>
            {options.map((option, index) => (
              <CheckboxInput
                key={index}
                label={option}
                value={chosen.includes(index)}
                // The board's own limit, enforced where a student meets it
                // rather than only where the marks are worked out (spec §10.1).
                isDisabled={isBusy || (!chosen.includes(index) && chosen.length >= limit)}
                onChange={(on: boolean) =>
                  onDraft({
                    kind: 'choice',
                    indexes: on
                      ? [...chosen, index].slice(0, limit)
                      : chosen.filter((entry) => entry !== index),
                  })
                }
              />
            ))}
          </Stack>
        </Stack>
      );
    }

    case 'MATCH': {
      const picks = draft.kind === 'match' ? draft.picks : {};
      const right = question.rightColumn ?? [];
      return (
        <Stack gap={3}>
          <Text color="secondary" type="supporting">
            {t('matchHint')}
          </Text>
          {(question.pairs ?? []).map((pair) => (
            <Stack key={pair.questionId} gap={2} className={styles.matchRow}>
              <Text>{pair.left}</Text>
              <Selector
                label={t('matchWith')}
                isLabelHidden
                value={picks[pair.questionId] === null ? '' : String(picks[pair.questionId])}
                onChange={(value: string) =>
                  onDraft({
                    kind: 'match',
                    picks: {...picks, [pair.questionId]: value === '' ? null : Number(value)},
                  })
                }
                isDisabled={isBusy}
                placeholder={t('choose')}
                options={right.map((item, index) => ({value: String(index), label: item}))}
              />
            </Stack>
          ))}
        </Stack>
      );
    }

    default:
      // Q7 and Q8 are marked by a teacher and never appear in instant-feedback
      // practice; the exam screen (M7) is where a student writes them.
      return (
        <Text color="secondary" type="supporting">
          {t('checkedByHand')}
        </Text>
      );
  }
}

// ---------------------------------------------------------------------------
// Once it has been answered
// ---------------------------------------------------------------------------

function Marked({question, draft}: {question: RunnerQuestion; draft: Draft}) {
  const t = useTranslations('practice');
  const correct = question.result?.correct ?? {};

  if (question.type === 'MATCH') {
    const picks = draft.kind === 'match' ? draft.picks : {};
    const right = question.rightColumn ?? [];
    return (
      <Stack gap={2}>
        {(question.pairs ?? []).map((pair) => {
          const wanted = correct.pairs?.find((entry) => entry.questionId === pair.questionId);
          const got = picks[pair.questionId];
          const hit = wanted !== undefined && got === wanted.rightIndex;
          return (
            <Stack
              key={pair.questionId}
              gap={1}
              className={`${styles.option} ${hit ? styles.optionCorrect : styles.optionWrong}`}
            >
              <Text weight="semibold">{pair.left}</Text>
              <Text color="secondary" type="supporting">
                {hit
                  ? right[wanted.rightIndex]
                  : t('youSaid', {
                      said: got === null || got === undefined ? '—' : (right[got] ?? '—'),
                      answer: wanted ? (right[wanted.rightIndex] ?? '—') : '—',
                    })}
              </Text>
            </Stack>
          );
        })}
      </Stack>
    );
  }

  if (question.type === 'FIB') {
    // What the student wrote, marked. The right answer is in the banner
    // underneath, so saying it here too would be the same sentence twice.
    const said = draft.kind === 'text' ? draft.value : '';
    return (
      <Stack
        gap={0}
        className={`${styles.option} ${
          question.result?.isCorrect ? styles.optionCorrect : styles.optionWrong
        }`}
      >
        <Text>{said || '—'}</Text>
      </Stack>
    );
  }

  const options = question.type === 'TF' ? [t('true'), t('false')] : (question.options ?? []);
  const rightIndexes =
    question.type === 'TF' ? [correct.bool === true ? 0 : 1] : (correct.indexes ?? []);
  const chosen =
    question.type === 'TF'
      ? draft.kind === 'bool' && draft.value !== null
        ? [draft.value ? 0 : 1]
        : []
      : draft.kind === 'choice'
        ? draft.indexes
        : [];

  return (
    <Stack gap={2} className={question.type === 'TF' ? undefined : styles.optionGrid}>
      {options.map((option, index) => {
        const isRight = rightIndexes.includes(index);
        const isChosen = chosen.includes(index);
        const tone = isRight ? styles.optionCorrect : isChosen ? styles.optionWrong : '';
        return (
          <HStack key={index} gap={2} vAlign="center" className={`${styles.option} ${tone}`}>
            <Text>{option}</Text>
            {isChosen ? (
              <Text color="secondary" type="supporting">
                {t('yourPick')}
              </Text>
            ) : null}
          </HStack>
        );
      })}
    </Stack>
  );
}

/** The right answer in words, for the banner that says what it was. */
function wordedAnswer(
  question: RunnerQuestion,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  const correct = question.result?.correct ?? {};

  switch (question.type) {
    case 'FIB':
      return correct.text ?? '';
    case 'TF':
      return correct.bool ? t('true') : t('false');
    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3':
      return (correct.indexes ?? [])
        .map((index) => question.options?.[index] ?? '')
        .filter(Boolean)
        .join(', ');
    case 'MATCH':
      return t('seeThePairs');
    default:
      return '';
  }
}
