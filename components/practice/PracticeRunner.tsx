'use client';

import {useCallback, useMemo, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {answerAction, finishAction, toggleBookmarkAction} from '@/app/s/(app)/practice/actions';
import styles from './Practice.module.css';
import {QuestionCard} from './QuestionCard';
import type {Draft, RunnerQuestion, RunnerView} from './types';

/**
 * One practice paper, one question at a time (spec §8.1, §12.2).
 *
 * The same component is the quick-test card on a concept page and the whole
 * screen for a chapter test or a mistakes run — they are the same thing at two
 * sizes, and a student who has learnt one has learnt the other.
 *
 * Checking is a round trip, every time. It would be faster to send the key
 * down with the paper and mark in the browser, and it would also mean the
 * answers were in the page before the question was asked (spec §8.3).
 */

export function PracticeRunner({
  view,
  heading,
  onDone,
}: {
  view: RunnerView;
  /** The card's own title, when it has one. The run page draws its own. */
  heading?: string;
  onDone?: () => void;
}) {
  const t = useTranslations('practice');
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [questions, setQuestions] = useState<RunnerQuestion[]>(view.questions);
  const [index, setIndex] = useState(() => firstUnanswered(view.questions));
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [finished, setFinished] = useState<{marks: number; total: number} | null>(null);

  const question = questions[index];
  const draft = question ? (drafts[question.questionId] ?? emptyDraft(question)) : null;

  const answeredCount = questions.filter((entry) => entry.result !== null).length;
  const earned = useMemo(
    () => questions.reduce((total, entry) => total + (entry.result?.marksAwarded ?? 0), 0),
    [questions],
  );

  const setDraft = useCallback(
    (next: Draft) => {
      if (!question) return;
      setDrafts((all) => ({...all, [question.questionId]: next}));
    },
    [question],
  );

  if (finished) {
    return (
      <Stack gap={4} className={styles.runner}>
        <Heading level={3}>{t('finishedTitle')}</Heading>
        <Text size="lg" weight="semibold">
          {t('finishedScore', {marks: finished.marks, total: finished.total})}
        </Text>
        <Text color="secondary">
          {t('finishedBlurb', {
            correct: questions.filter((entry) => entry.result?.isCorrect).length,
            count: questions.length,
          })}
        </Text>
        <HStack gap={2} wrap="wrap">
          {onDone ? <Button variant="secondary" label={t('again')} onClick={onDone} /> : null}
          <Button
            variant="ghost"
            label={t('backToPractice')}
            onClick={() => router.push('/s/practice')}
          />
        </HStack>
      </Stack>
    );
  }

  if (!question || !draft) {
    return <Text color="secondary">{t('nothingToPractise')}</Text>;
  }

  const isLast = index === questions.length - 1;
  const hasAnswer = question.result !== null;

  const check = () => {
    startTransition(async () => {
      const outcome = await answerAction(view.attemptId, inputsFor(question, draft));
      if (!outcome.ok || !outcome.result) return;
      const result = outcome.result;
      setQuestions((all) => all.map((entry, at) => (at === index ? {...entry, result} : entry)));
    });
  };

  const next = () => {
    if (!isLast) {
      setIndex(index + 1);
      return;
    }
    startTransition(async () => {
      const result = await finishAction(view.attemptId);
      setFinished({
        marks: result?.scoreAuto ?? earned,
        total: result?.totalMarks ?? view.totalMarks,
      });
      router.refresh();
    });
  };

  return (
    <Stack gap={3} className={styles.runner}>
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        {heading ? <Heading level={3}>{heading}</Heading> : null}
        <Text color="secondary" type="supporting">
          {t('questionOf', {
            number: index + 1,
            count: questions.length,
            section: question.section,
          })}
        </Text>
      </HStack>

      <HStack gap={1} className={styles.progressTrack}>
        {questions.map((entry, at) => (
          <Stack
            key={entry.questionId}
            as="span"
            className={`${styles.progressStep} ${
              entry.result !== null || at < index ? styles.progressDone : ''
            }`}
          />
        ))}
      </HStack>

      <QuestionCard question={question} draft={draft} onDraft={setDraft} isBusy={pending} />

      <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
        <HStack gap={2} vAlign="center">
          <Badge
            variant={answeredCount > 0 ? 'success' : 'neutral'}
            label={t('earned', {marks: earned, total: view.totalMarks})}
          />
          <Button
            variant="ghost"
            size="sm"
            label={question.bookmarked ? t('bookmarked') : t('bookmark')}
            isDisabled={pending}
            onClick={() => {
              const id = question.questionId;
              startTransition(async () => {
                const saved = await toggleBookmarkAction(id);
                setQuestions((all) =>
                  all.map((entry) =>
                    entry.questionId === id ? {...entry, bookmarked: saved} : entry,
                  ),
                );
              });
            }}
          />
        </HStack>

        {hasAnswer ? (
          <Button
            variant="primary"
            label={isLast ? t('finish') : t('nextQuestion')}
            onClick={next}
            isDisabled={pending}
          />
        ) : (
          <Button
            variant="primary"
            label={t('checkAnswer')}
            onClick={check}
            isDisabled={pending || !isAnswered(draft)}
          />
        )}
      </HStack>
    </Stack>
  );
}

function firstUnanswered(questions: readonly RunnerQuestion[]): number {
  const at = questions.findIndex((question) => question.result === null);
  return at === -1 ? Math.max(0, questions.length - 1) : at;
}

function emptyDraft(question: RunnerQuestion): Draft {
  switch (question.type) {
    case 'FIB':
      return {kind: 'text', value: ''};
    case 'TF':
      return {kind: 'bool', value: null};
    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3':
      return {kind: 'choice', indexes: []};
    case 'MATCH':
      return {
        kind: 'match',
        picks: Object.fromEntries((question.pairs ?? []).map((pair) => [pair.questionId, null])),
      };
    default:
      return {kind: 'none'};
  }
}

function isAnswered(draft: Draft): boolean {
  switch (draft.kind) {
    case 'text':
      return draft.value.trim().length > 0;
    case 'bool':
      return draft.value !== null;
    case 'choice':
      return draft.indexes.length > 0;
    case 'match':
      return Object.values(draft.picks).some((pick) => pick !== null);
    default:
      return false;
  }
}

/** One screen control can be several bank questions: Q6 is four (D-16). */
function inputsFor(question: RunnerQuestion, draft: Draft) {
  if (draft.kind === 'match') {
    return (question.pairs ?? []).map((pair) => ({
      questionId: pair.questionId,
      answer:
        draft.picks[pair.questionId] === null || draft.picks[pair.questionId] === undefined
          ? ({kind: 'none'} as const)
          : ({kind: 'match', rightIndex: draft.picks[pair.questionId]!} as const),
    }));
  }

  if (draft.kind === 'bool') {
    return [
      {
        questionId: question.questionId,
        answer:
          draft.value === null
            ? ({kind: 'none'} as const)
            : ({kind: 'bool', value: draft.value} as const),
      },
    ];
  }

  return [{questionId: question.questionId, answer: draft}];
}
