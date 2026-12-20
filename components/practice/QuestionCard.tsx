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
import {useIsPhone} from '@/components/useIsPhone';
import {plainText} from '@/lib/practice/body';
import {QuestionText} from './QuestionText';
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
 *
 * Text is drawn by `QuestionText`: `code` spans as code, diagrams as pictures.
 */

export function QuestionCard({
  question,
  draft,
  onDraft,
  isBusy,
  onEnter,
}: {
  question: RunnerQuestion;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  isBusy: boolean;
  /** Enter in a typed answer: check it (spec §10.2 has Enter = Save and next). */
  onEnter?: () => void;
}) {
  const t = useTranslations('practice');
  const result = question.result;

  return (
    <VStack gap={5}>
      {question.type === 'MATCH' ? null : (
        <Text type="large" display="block">
          <QuestionText questionId={question.questionId} text={question.body} />
        </Text>
      )}

      {result ? (
        // The verdict's colours come in on a short fade (D-156).
        <div className="motion-fade">
          <Marked question={question} draft={draft} />
        </div>
      ) : (
        <Live
          question={question}
          draft={draft}
          onDraft={onDraft}
          isBusy={isBusy}
          onEnter={onEnter}
        />
      )}

      {result ? (
        <div className="motion-fade-up">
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
        </div>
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
  onEnter,
}: {
  question: RunnerQuestion;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  isBusy: boolean;
  onEnter?: () => void;
}) {
  const t = useTranslations('practice');
  const isPhone = useIsPhone();
  const options = question.options ?? [];
  const text = (value: string) => (
    <Text>
      <QuestionText questionId={question.questionId} text={value} />
    </Text>
  );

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
          onEnter={onEnter}
          enterKeyHint="done"
          // The board's answers are exact: `alt+p`, `<form>`, `.jpg`. A
          // phone keyboard that capitalises or "corrects" them makes a right
          // answer wrong (spec §2.2).
          autoComplete="off"
          autoCapitalize="off"
          hasAutoCorrect={false}
          hasSpellCheck={false}
          // Typing straight away on a desktop; a phone keeps its keyboard
          // down until the student taps, so the question stays in view.
          hasAutoFocus={!isPhone}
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
            <RadioListItem key={index} value={String(index)} label={text(option)} />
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
              label={text(option)}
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
      const pairs = question.pairs ?? [];
      const matched = pairs.filter((pair) => picks[pair.questionId] != null).length;
      return (
        <VStack gap={4}>
          <Text color="secondary">{t('matchHint')}</Text>
          <VStack gap={3}>
            {pairs.map((pair) => {
              const pick = picks[pair.questionId];
              // A right-hand item goes with one left-hand item: those already
              // chosen in another row cannot be chosen again (clear it there,
              // or here, to move it).
              const usedElsewhere = new Set(
                pairs
                  .filter((other) => other.questionId !== pair.questionId)
                  .map((other) => picks[other.questionId])
                  .filter((value): value is number => value != null),
              );
              return (
                <Grid
                  key={pair.questionId}
                  columns={{minWidth: 220, max: 2}}
                  gap={3}
                  align="center"
                >
                  {text(pair.left)}
                  <Selector
                    label={t('matchFor', {item: plainText(pair.left)})}
                    isLabelHidden
                    hasClear
                    value={pick == null ? null : String(pick)}
                    onChange={(value: string | null) =>
                      onDraft({
                        kind: 'match',
                        picks: {
                          ...picks,
                          [pair.questionId]: value === null || value === '' ? null : Number(value),
                        },
                      })
                    }
                    isDisabled={isBusy}
                    placeholder={t('choose')}
                    options={right.map((item, index) => ({
                      value: String(index),
                      label: item,
                      disabled: usedElsewhere.has(index),
                    }))}
                    width="100%"
                  />
                </Grid>
              );
            })}
          </VStack>
          {/* Check opens once every item has a match. */}
          <Text type="supporting" color="secondary">
            {t('matchedOf', {done: matched, total: pairs.length})}
          </Text>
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
              label={
                <Text weight="semibold">
                  <QuestionText questionId={question.questionId} text={pair.left} />
                </Text>
              }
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
            label={
              <Text>
                <QuestionText questionId={question.questionId} text={option} />
              </Text>
            }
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

/**
 * The right answer in words: for the banner that says what it was, and for
 * the list of wrong answers at the end of a session. The banner sits over the
 * marked pairs of a match, so it points at them; the end list has no pairs
 * on show and spells them out (`withPairs`).
 */
export function wordedAnswer(
  question: RunnerQuestion,
  t: (key: string, values?: Record<string, string | number>) => string,
  {withPairs = false}: {withPairs?: boolean} = {},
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
        .map((index) => plainText(question.options?.[index] ?? ''))
        .filter(Boolean)
        .join(', ');
    case 'MATCH':
      if (!withPairs) return t('seeThePairs');
      return (question.pairs ?? [])
        .map((pair) => {
          const wanted = correct.pairs?.find((entry) => entry.questionId === pair.questionId);
          const answer = wanted ? (question.rightColumn?.[wanted.rightIndex] ?? '—') : '—';
          return `${plainText(pair.left)} → ${answer}`;
        })
        .join('; ');
    default:
      return '';
  }
}
