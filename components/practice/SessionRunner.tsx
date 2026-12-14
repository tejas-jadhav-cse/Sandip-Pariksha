'use client';

import {useCallback, useEffect, useMemo, useRef, useState, useTransition} from 'react';
import Link from 'next/link';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {toggleBookmarkAction} from '@/app/s/(app)/practice/actions';
import {type AnswerInput, type KeyedQuestion, checkShown} from '@/lib/engine/check';
import type {ScoringRules} from '@/lib/engine/score';
import type {ViewQuestion} from '@/lib/engine/view';
import styles from './Practice.module.css';
import {QuestionCard} from './QuestionCard';
import type {Draft, RunnerQuestion, RunnerResult} from './types';

/**
 * A practice session, checked in the browser (v2 §4).
 *
 * The batch arrived with its answers. Each Check runs `checkShown` — the same
 * function the server's exam path is built from — and shows the verdict and
 * the explanation at once, with no request. When the session ends ("End
 * practice", the last question, or the tab closing) the summary is posted;
 * if the page is going away it goes by `navigator.sendBeacon`. It is
 * cumulative and keyed by a session id made here, so a beacon sent when the
 * tab was hidden and the post at the end make one session, not two.
 *
 * Bookmarking stays a small request of its own, as before.
 */

export interface SessionRunnerProps {
  title: string;
  kind: 'CHAPTER' | 'CONCEPT' | 'MISTAKES' | 'BOOKMARKS' | 'TYPE';
  chapterId: string | null;
  conceptId: string | null;
  seed: number;
  questions: (ViewQuestion & {bookmarked: boolean})[];
  keys: KeyedQuestion[];
  rules: ScoringRules;
  /** Where "Practise again" goes: this same session, freshly drawn. */
  againHref: string;
}

interface Tally {
  attempted: number;
  correct: number;
  marks: number;
  possible: number;
  wrong: number;
}

export function SessionRunner(props: SessionRunnerProps) {
  const t = useTranslations('practice');
  const [pending, startTransition] = useTransition();

  const byId = useMemo(() => new Map(props.keys.map((key) => [key.id, key])), [props.keys]);
  const [questions, setQuestions] = useState<RunnerQuestion[]>(() =>
    props.questions.map((question) => ({...question, result: null})),
  );
  const [index, setIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [finished, setFinished] = useState<Tally | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  // Per bank question, for the summary. A ref, so the unload handler reads
  // the latest without re-subscribing on every answer.
  const results = useRef(new Map<string, {isCorrect: boolean; marksAwarded: number}>());
  // How many answers the server has been sent. A summary is cumulative, so
  // a beacon fired when the tab was hidden and the final post at the end are
  // the same session growing, not two sessions (the server merges them).
  const sentCount = useRef(0);
  const startedAt = useRef(new Date());
  const clientId = useRef(newClientId());

  const summary = useCallback(
    () => ({
      clientId: clientId.current,
      kind: props.kind,
      chapterId: props.chapterId,
      conceptId: props.conceptId,
      startedAt: startedAt.current.toISOString(),
      timeTakenS: Math.round((Date.now() - startedAt.current.getTime()) / 1000),
      results: [...results.current].map(([questionId, value]) => ({questionId, ...value})),
    }),
    [props.kind, props.chapterId, props.conceptId],
  );

  // Closing the tab mid-session still saves what was done.
  useEffect(() => {
    const flush = () => {
      if (results.current.size <= sentCount.current) return;
      sentCount.current = results.current.size;
      const body = new Blob([JSON.stringify(summary())], {type: 'text/plain'});
      navigator.sendBeacon('/api/practice/sessions', body);
    };
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHidden);
      // Leaving for another page inside the app unmounts this: same thing.
      flush();
    };
  }, [summary]);

  const question = questions[index];
  const draft = question ? (drafts[question.questionId] ?? emptyDraft(question)) : null;
  const answered = questions.filter((entry) => entry.result !== null);
  const earned = answered.reduce((total, entry) => total + (entry.result?.marksAwarded ?? 0), 0);

  const setDraft = useCallback(
    (next: Draft) => {
      if (!question) return;
      setDrafts((all) => ({...all, [question.questionId]: next}));
    },
    [question],
  );

  const end = () => {
    const tally: Tally = {
      attempted: answered.length,
      correct: answered.filter((entry) => entry.result?.isCorrect).length,
      marks: earned,
      possible: answered.reduce((total, entry) => total + (entry.result?.marksPossible ?? 0), 0),
      wrong: answered.filter((entry) => !entry.result?.isCorrect).length,
    };
    setFinished(tally);
    if (results.current.size <= sentCount.current) {
      setSaveState(results.current.size > 0 ? 'saved' : 'idle');
      return;
    }
    sentCount.current = results.current.size;
    setSaveState('saving');
    startTransition(async () => {
      try {
        const response = await fetch('/api/practice/sessions', {
          method: 'POST',
          headers: {'Content-Type': 'text/plain'},
          body: JSON.stringify(summary()),
          keepalive: true,
        });
        setSaveState(response.ok ? 'saved' : 'failed');
      } catch {
        setSaveState('failed');
      }
    });
  };

  if (finished) {
    return (
      <Stack gap={4} className={styles.runner}>
        <Heading level={2}>{t('sessionDone')}</Heading>
        <HStack gap={3} wrap="wrap">
          <Badge variant="neutral" label={t('sessionAttempted', {count: finished.attempted})} />
          <Badge variant="success" label={t('sessionCorrect', {count: finished.correct})} />
          {finished.wrong > 0 ? (
            <Badge variant="error" label={t('sessionWrong', {count: finished.wrong})} />
          ) : null}
        </HStack>
        <Text size="lg" weight="semibold">
          {t('finishedScore', {marks: finished.marks, total: finished.possible})}
        </Text>
        <Text color="secondary">
          {finished.attempted === 0
            ? t('sessionNothing')
            : finished.wrong > 0
              ? t('sessionWrongNote', {count: finished.wrong})
              : t('sessionAllRight')}
        </Text>
        {saveState === 'failed' ? (
          <Text color="secondary" type="supporting">
            {t('sessionSaveFailed')}
          </Text>
        ) : null}
        <HStack gap={2} wrap="wrap">
          <Button as={Link} href={props.againHref} variant="primary" label={t('again')} />
          <Button as={Link} href="/s/practice" variant="secondary" label={t('backToPractice')} />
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
    const outcome = checkShown(
      question,
      inputsFor(question, draft),
      byId,
      props.seed,
      props.rules,
    );
    for (const entry of outcome.perQuestion) {
      results.current.set(entry.questionId, {
        isCorrect: entry.isCorrect,
        marksAwarded: entry.marksAwarded,
      });
    }
    const result: RunnerResult = {
      isCorrect: outcome.isCorrect,
      marksAwarded: outcome.marksAwarded,
      marksPossible: outcome.marksPossible,
      correct: outcome.correct,
      explanation: outcome.explanation,
    };
    setQuestions((all) => all.map((entry, at) => (at === index ? {...entry, result} : entry)));
  };

  return (
    <Stack gap={3} className={styles.runner}>
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <Heading level={2}>{props.title}</Heading>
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

      <QuestionCard question={question} draft={draft} onDraft={setDraft} isBusy={false} />

      <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Badge
            variant={answered.length > 0 ? 'success' : 'neutral'}
            label={t('sessionScore', {correct: answered.filter((e) => e.result?.isCorrect).length, count: answered.length})}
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
          <Button variant="secondary" size="sm" label={t('endPractice')} onClick={end} />
        </HStack>

        {hasAnswer ? (
          <Button
            variant="primary"
            label={isLast ? t('finish') : t('nextQuestion')}
            onClick={isLast ? end : () => setIndex(index + 1)}
          />
        ) : (
          <Button
            variant="primary"
            label={t('checkAnswer')}
            onClick={check}
            isDisabled={!isAnswered(draft)}
          />
        )}
      </HStack>
    </Stack>
  );
}

function newClientId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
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
function inputsFor(question: RunnerQuestion, draft: Draft): AnswerInput[] {
  if (draft.kind === 'match') {
    return (question.pairs ?? []).map((pair) => {
      const pick = draft.picks[pair.questionId];
      return {
        questionId: pair.questionId,
        answer:
          pick === null || pick === undefined
            ? {kind: 'none'}
            : {kind: 'match', rightIndex: pick},
      };
    });
  }
  if (draft.kind === 'bool') {
    return [
      {
        questionId: question.questionId,
        answer: draft.value === null ? {kind: 'none'} : {kind: 'bool', value: draft.value},
      },
    ];
  }
  return [{questionId: question.questionId, answer: draft}];
}
