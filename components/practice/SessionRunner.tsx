'use client';

import {useCallback, useEffect, useMemo, useRef, useState, useTransition} from 'react';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Divider} from '@astryxdesign/core/Divider';
import {Heading} from '@astryxdesign/core/Heading';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {type AnswerInput, type KeyedQuestion, checkShown} from '@/lib/engine/check';
import type {ScoringRules} from '@/lib/engine/score';
import type {ViewQuestion} from '@/lib/engine/view';
import {QuestionCard} from './QuestionCard';
import type {Draft, RunnerQuestion, RunnerResult} from './types';

/**
 * A practice session, checked in the browser (v2 §4).
 *
 * The batch arrived with its answers. Each Check runs `checkShown` — the same
 * function the server's exam path is built from — and shows the verdict and
 * the explanation at once, with no request. When the session ends ("End
 * practice", the last question, or the tab closing) the answers not yet sent
 * are posted — by `navigator.sendBeacon` if the page is going away — keyed by
 * a session id made here, so every part adds to one session.
 *
 * Laid out as the Astryx form-wizard template's step (D-137): the page frame
 * holds the title, then a progress track, one question with no card around
 * it, and the actions under a divider — leaving on the left, going on to the
 * right.
 */

export interface SessionRunnerProps {
  kind: 'CHAPTER' | 'CONCEPT' | 'TYPE';
  chapterId: string | null;
  conceptId: string | null;
  seed: number;
  questions: ViewQuestion[];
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
  const [, startTransition] = useTransition();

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
  // Which answers the server already has. Each post carries only the rest,
  // so a beacon when the tab was hidden and the post at the end add up to
  // one session without counting anything twice (D-118).
  const sentIds = useRef(new Set<string>());
  const startedAt = useRef(new Date());
  const clientId = useRef(newClientId());

  /** The answers not yet sent, marked as sent; null when there are none. */
  const takeUnsent = useCallback(() => {
    const unsent = [...results.current].filter(([questionId]) => !sentIds.current.has(questionId));
    if (unsent.length === 0) return null;
    for (const [questionId] of unsent) sentIds.current.add(questionId);
    return unsent.map(([questionId, value]) => ({questionId, ...value}));
  }, []);

  const summary = useCallback(
    (part: {questionId: string; isCorrect: boolean; marksAwarded: number}[]) => ({
      clientId: clientId.current,
      kind: props.kind,
      chapterId: props.chapterId,
      conceptId: props.conceptId,
      startedAt: startedAt.current.toISOString(),
      timeTakenS: Math.round((Date.now() - startedAt.current.getTime()) / 1000),
      results: part,
    }),
    [props.kind, props.chapterId, props.conceptId],
  );

  // Closing the tab mid-session still saves what was done.
  useEffect(() => {
    const flush = () => {
      const part = takeUnsent();
      if (!part) return;
      const body = new Blob([JSON.stringify(summary(part))], {type: 'text/plain'});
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
  }, [summary, takeUnsent]);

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
    const part = takeUnsent();
    if (!part) {
      setSaveState(results.current.size > 0 ? 'saved' : 'idle');
      return;
    }
    setSaveState('saving');
    startTransition(async () => {
      try {
        const response = await fetch('/api/practice/sessions', {
          method: 'POST',
          headers: {'Content-Type': 'text/plain'},
          body: JSON.stringify(summary(part)),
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
      <VStack gap={6}>
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={2}>{t('sessionDone')}</Heading>
            <Text color="secondary">
              {finished.attempted === 0
                ? t('sessionNothing')
                : finished.wrong > 0
                  ? t('sessionWrongNote', {count: finished.wrong})
                  : t('sessionAllRight')}
            </Text>
          </VStack>
          {finished.attempted > 0 ? (
            <ProgressBar
              label={t('finishedScore', {marks: finished.marks, total: finished.possible})}
              value={finished.marks}
              max={finished.possible}
              variant={finished.wrong > 0 ? 'accent' : 'success'}
            />
          ) : null}
          <HStack gap={2} wrap="wrap">
            <Badge variant="neutral" label={t('sessionAttempted', {count: finished.attempted})} />
            <Badge variant="success" label={t('sessionCorrect', {count: finished.correct})} />
            {finished.wrong > 0 ? (
              <Badge variant="error" label={t('sessionWrong', {count: finished.wrong})} />
            ) : null}
          </HStack>
        </VStack>

        {saveState === 'failed' ? (
          <Banner status="warning" collapsible={false} title={t('sessionSaveFailed')} />
        ) : null}

        <Divider />
        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button href="/s/practice" variant="secondary" label={t('backToPractice')} />
          <Button href={props.againHref} variant="primary" label={t('again')} />
        </HStack>
      </VStack>
    );
  }

  if (!question || !draft) {
    return <Text color="secondary">{t('nothingToPractise')}</Text>;
  }

  const isLast = index === questions.length - 1;
  const hasAnswer = question.result !== null;

  const check = () => {
    const outcome = checkShown(question, inputsFor(question, draft), byId, props.seed, props.rules);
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
    <VStack gap={6}>
      {/* Where the student is: the bar's own label is the "Question 3 of 20"
          line, so the count is said once and the bar is named by it. */}
      <ProgressBar
        label={t('questionOf', {
          number: index + 1,
          count: questions.length,
          section: question.section,
        })}
        value={index + (hasAnswer ? 1 : 0)}
        max={questions.length}
      />

      <QuestionCard question={question} draft={draft} onDraft={setDraft} isBusy={false} />

      <VStack gap={4}>
        <Divider />
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Button variant="secondary" label={t('endPractice')} onClick={end} />
          <StackItem size="fill">
            <Text type="supporting" color="secondary">
              {t('sessionScore', {
                correct: answered.filter((e) => e.result?.isCorrect).length,
                count: answered.length,
              })}
            </Text>
          </StackItem>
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
      </VStack>
    </VStack>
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
          pick === null || pick === undefined ? {kind: 'none'} : {kind: 'match', rightIndex: pick},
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
