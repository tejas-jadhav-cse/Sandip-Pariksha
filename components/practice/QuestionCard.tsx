'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {Grid} from '@astryxdesign/core/Grid';
import {Icon} from '@astryxdesign/core/Icon';
import {List, ListItem} from '@astryxdesign/core/List';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import type {Draft, RunnerQuestion} from './types';

/**
 * One question, as a student answers it (design/StudentChapter.dc.html).
 *
 * Two states, and they are deliberately different controls. While the question
 * is open it is a real Astryx input — radio list, checkbox list, a text box —
 * so it is keyboard-usable and labelled. Once it has been answered it stops
 * being a control at all and becomes a marked-up reading of what happened: a
 * divided list with the right option ticked, a wrong choice crossed, the
 * explanation in a banner underneath (D-137: no coloured borders).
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
    <VStack gap={5}>
      {question.type === 'MATCH' ? null : (
        <Text type="large" display="block">
          {question.body}
        </Text>
      )}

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
    </VStack>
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
        <CheckboxList
          label={t('yourAnswer')}
          description={t('selectExactly', {count: limit})}
          value={chosen.map(String)}
          onChange={(values: string[]) => {
            // Kept in the order they were ticked, as before, and never past
            // the board's limit.
            const next = values.map(Number);
            const kept = chosen.filter((entry) => next.includes(entry));
            const added = next.filter((entry) => !chosen.includes(entry));
            onDraft({kind: 'choice', indexes: [...kept, ...added].slice(0, limit)});
          }}
          isDisabled={isBusy}
        >
          {options.map((option, index) => (
            <CheckboxListItem
              key={index}
              value={String(index)}
              // A node, not a string: a list row cuts a string label to one
              // line, and an option is read whole.
              label={<Text>{option}</Text>}
              // The board's own limit, enforced where a student meets it
              // rather than only where the marks are worked out (spec §10.1).
              isDisabled={!chosen.includes(index) && chosen.length >= limit}
            />
          ))}
        </CheckboxList>
      );
    }

    case 'MATCH': {
      const picks = draft.kind === 'match' ? draft.picks : {};
      const right = question.rightColumn ?? [];
      return (
        <VStack gap={4}>
          <Text color="secondary">{t('matchHint')}</Text>
          <VStack gap={3}>
            {(question.pairs ?? []).map((pair) => (
              <Grid key={pair.questionId} columns={{minWidth: 220, max: 2}} gap={3} align="center">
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
                  width="100%"
                />
              </Grid>
            ))}
          </VStack>
        </VStack>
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

/** A tick for the right answer, a cross for a wrong one, nothing otherwise. */
function Mark({tone, label}: {tone: 'right' | 'wrong' | null; label?: string}) {
  if (tone === 'right') return <Icon icon="success" color="success" label={label} />;
  if (tone === 'wrong') return <Icon icon="error" color="error" label={label} />;
  return null;
}

function Marked({question, draft}: {question: RunnerQuestion; draft: Draft}) {
  const t = useTranslations('practice');
  const correct = question.result?.correct ?? {};

  if (question.type === 'MATCH') {
    const picks = draft.kind === 'match' ? draft.picks : {};
    const right = question.rightColumn ?? [];
    return (
      <List hasDividers edge="flush">
        {(question.pairs ?? []).map((pair) => {
          const wanted = correct.pairs?.find((entry) => entry.questionId === pair.questionId);
          const got = picks[pair.questionId];
          const hit = wanted !== undefined && got === wanted.rightIndex;
          return (
            <ListItem
              key={pair.questionId}
              align="first-line"
              label={<Text weight="semibold">{pair.left}</Text>}
              description={
                <Text type="supporting" color="secondary">
                  {hit
                    ? right[wanted.rightIndex]
                    : t('youSaid', {
                        said: got === null || got === undefined ? '—' : (right[got] ?? '—'),
                        answer: wanted ? (right[wanted.rightIndex] ?? '—') : '—',
                      })}
                </Text>
              }
              endContent={<Mark tone={hit ? 'right' : 'wrong'} />}
            />
          );
        })}
      </List>
    );
  }

  if (question.type === 'FIB') {
    // What the student wrote, marked. The right answer is in the banner
    // underneath, so saying it here too would be the same sentence twice.
    const said = draft.kind === 'text' ? draft.value : '';
    const isRight = question.result?.isCorrect === true;
    return (
      <List hasDividers edge="flush">
        <ListItem
          label={<Text>{said || '—'}</Text>}
          endContent={
            <HStack gap={2} vAlign="center">
              <Badge variant={isRight ? 'success' : 'error'} label={t('yourPick')} />
              <Mark tone={isRight ? 'right' : 'wrong'} />
            </HStack>
          }
        />
      </List>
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
    <List hasDividers edge="flush">
      {options.map((option, index) => {
        const isRight = rightIndexes.includes(index);
        const isChosen = chosen.includes(index);
        return (
          <ListItem
            key={index}
            align="first-line"
            label={<Text>{option}</Text>}
            endContent={
              <HStack gap={2} vAlign="center">
                {isChosen ? (
                  <Badge variant={isRight ? 'success' : 'error'} label={t('yourPick')} />
                ) : null}
                <Mark
                  tone={isRight ? 'right' : isChosen ? 'wrong' : null}
                  label={isRight ? t('correct') : undefined}
                />
              </HStack>
            }
          />
        );
      })}
    </List>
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
