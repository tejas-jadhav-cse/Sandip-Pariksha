'use client';

import {useCallback, useEffect, useMemo, useRef, useState, useTransition} from 'react';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Divider} from '@astryxdesign/core/Divider';
import {Heading} from '@astryxdesign/core/Heading';
import {List, ListItem} from '@astryxdesign/core/List';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {Spinner} from '@astryxdesign/core/Spinner';
import {ArrowLeft} from 'lucide-react';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {type AnswerInput, type KeyedQuestion, checkShown} from '@/lib/engine/check';
import type {ScoringRules} from '@/lib/engine/score';
import type {ViewQuestion} from '@/lib/engine/view';
import {type SavedSession, clearSession, readSession, writeSession} from '@/lib/practice/resume';
import {isAnswered} from '@/lib/practice/draft';
import {QuestionCard, wordedAnswer} from './QuestionCard';
import {QuestionText} from './QuestionText';
import {SessionCelebration} from './SessionCelebration';
import {haptic} from '@/lib/motion/extras/haptics';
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
 * A question can be skipped (it is not answered, so it is not wrong either)
 * and the student can step back to earlier ones. The batch, the answers and
 * the place are kept in this tab's sessionStorage, so a refresh carries on
 * with the same questions instead of drawing new ones — still without asking
 * the server anything more (D-113).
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
  /** This student and this session's address: where the tab keeps its place. */
  storageKey: string;
}

interface Tally {
  attempted: number;
  correct: number;
  marks: number;
  possible: number;
  wrong: number;
  skipped: number;
}

/**
 * Chooses the batch: the one this tab was already working through, if the
 * page was refreshed, else the one the server just drew. Until it has looked
 * (sessionStorage is only there in the browser) it shows a placeholder, so
 * the first paint is never a question that is about to be swapped.
 */
export function SessionRunner(props: SessionRunnerProps) {
  const [start, setStart] = useState<SavedSession | null>(null);
  // The batch this page was rendered with. Decided once per mount: the page
  // gives each drawn batch its own key, so a new draw is a new mount.
  const drawn = useRef(props);

  useEffect(() => {
    const fresh = drawn.current;
    setStart(
      readSession(fresh.storageKey) ?? {
        v: 1,
        questions: fresh.questions.map((question) => ({...question, result: null})),
        keys: fresh.keys,
        seed: fresh.seed,
        rules: fresh.rules,
        drafts: {},
        index: 0,
        skipped: [],
        results: [],
        sent: [],
        clientId: newClientId(),
        startedAt: new Date().toISOString(),
      },
    );
  }, []);

  if (!start) {
    return (
      <VStack gap={6} aria-busy="true">
        <Skeleton height={8} radius="rounded" />
        <Skeleton height={28} />
        <Skeleton height={160} />
      </VStack>
    );
  }
  return <Session {...props} start={start} />;
}

function Session(props: SessionRunnerProps & {start: SavedSession}) {
  const t = useTranslations('practice');
  const [, startTransition] = useTransition();
  const {start, storageKey} = props;

  const byId = useMemo(() => new Map(start.keys.map((key) => [key.id, key])), [start.keys]);
  const [questions, setQuestions] = useState<RunnerQuestion[]>(start.questions);
  const [index, setIndexState] = useState(start.index);
  // Which way the last move went, for the question's slide (D-156).
  const direction = useRef<'forward' | 'back'>('forward');
  const setIndex = (to: number) => {
    direction.current = to < index ? 'back' : 'forward';
    setIndexState(to);
  };
  const [drafts, setDrafts] = useState<Record<string, Draft>>(start.drafts);
  const [skipped, setSkipped] = useState<string[]>(start.skipped);
  const [finished, setFinished] = useState<Tally | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [isConfirmingEnd, setIsConfirmingEnd] = useState(false);
  const primary = useRef<HTMLButtonElement>(null);

  // Per bank question, for the summary. A ref, so the unload handler reads
  // the latest without re-subscribing on every answer.
  const results = useRef(new Map(start.results));
  // Which answers the server already has. Each post carries only the rest,
  // so a beacon when the tab was hidden and the post at the end add up to
  // one session without counting anything twice (D-118).
  const sentIds = useRef(new Set(start.sent));
  const startedAt = useRef(new Date(start.startedAt));
  const clientId = useRef(start.clientId);

  // What a refresh needs to carry on, kept current for the unload handler.
  const progress = useRef({questions, drafts, index, skipped});

  const save = useCallback(() => {
    writeSession(storageKey, {
      ...start,
      ...progress.current,
      results: [...results.current],
      sent: [...sentIds.current],
    });
  }, [start, storageKey]);

  useEffect(() => {
    progress.current = {questions, drafts, index, skipped};
    if (!finished) save();
  }, [questions, drafts, index, skipped, finished, save]);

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

  // Closing the tab mid-session still saves what was done. What was sent is
  // written to the tab's storage too, so the page a refresh brings back does
  // not send it again.
  const isDone = finished !== null;
  useEffect(() => {
    const flush = () => {
      const part = takeUnsent();
      if (!part) return;
      const body = new Blob([JSON.stringify(summary(part))], {type: 'text/plain'});
      navigator.sendBeacon('/api/practice/sessions', body);
      if (!isDone) save();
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
  }, [summary, takeUnsent, save, isDone]);

  const question = questions[index];
  const draft = question ? (drafts[question.questionId] ?? emptyDraft(question)) : null;
  const answered = questions.filter((entry) => entry.result !== null);
  const skippedOpen = questions.filter(
    (entry) => entry.result === null && skipped.includes(entry.questionId),
  );

  const setDraft = useCallback(
    (next: Draft) => {
      if (!question) return;
      setDrafts((all) => ({...all, [question.questionId]: next}));
    },
    [question],
  );

  /** `alsoSkipped`: the last question, skipped on the way out. */
  const end = (alsoSkipped?: string) => {
    setIsConfirmingEnd(false);
    const skippedCount =
      skippedOpen.length +
      (alsoSkipped && !skippedOpen.some((entry) => entry.questionId === alsoSkipped) ? 1 : 0);
    const tally: Tally = {
      attempted: answered.length,
      correct: answered.filter((entry) => entry.result?.isCorrect).length,
      marks: answered.reduce((total, entry) => total + (entry.result?.marksAwarded ?? 0), 0),
      possible: answered.reduce((total, entry) => total + (entry.result?.marksPossible ?? 0), 0),
      wrong: answered.filter((entry) => !entry.result?.isCorrect).length,
      skipped: skippedCount,
    };
    setFinished(tally);
    // The session is over: a refresh or "Practise again" starts a new one.
    clearSession(storageKey);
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
    const wrong = questions.filter((entry) => entry.result && !entry.result.isCorrect);
    return (
      <VStack gap={6}>
        <VStack gap={4}>
          <VStack gap={1}>
            <SessionCelebration
              isEarned={finished.possible > 0 && finished.marks / finished.possible >= 0.8}
            />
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
            {finished.skipped > 0 ? (
              <Badge variant="neutral" label={t('sessionSkipped', {count: finished.skipped})} />
            ) : null}
          </HStack>
          {saveState === 'saving' ? (
            <HStack gap={2} vAlign="center" role="status">
              <Spinner size="sm" aria-label={t('sessionSaving')} />
              <Text type="supporting" color="secondary">
                {t('sessionSaving')}
              </Text>
            </HStack>
          ) : saveState === 'saved' ? (
            <Text type="supporting" color="secondary" role="status">
              {t('sessionSaved')}
            </Text>
          ) : null}
        </VStack>

        {saveState === 'failed' ? (
          <Banner status="warning" collapsible={false} title={t('sessionSaveFailed')} />
        ) : null}

        {/* The ones to read again, each with its right answer (and the
            explanation where the question has one). */}
        {wrong.length > 0 ? (
          <VStack gap={3} as="section">
            <Heading level={3}>{t('readAgain')}</Heading>
            <List hasDividers edge="flush">
              {wrong.map((entry) => (
                <ListItem
                  key={entry.questionId}
                  align="first-line"
                  label={
                    <Text>
                      {entry.type === 'MATCH' ? (
                        t('matchQuestion')
                      ) : (
                        <QuestionText questionId={entry.questionId} text={entry.body} />
                      )}
                    </Text>
                  }
                  description={
                    <VStack gap={1}>
                      <Text type="supporting">
                        {t('rightAnswer', {answer: wordedAnswer(entry, t, {withPairs: true})})}
                      </Text>
                      {entry.result?.explanation ? (
                        <Text type="supporting" color="secondary">
                          <QuestionText
                            questionId={entry.questionId}
                            text={entry.result.explanation}
                          />
                        </Text>
                      ) : null}
                    </VStack>
                  }
                />
              ))}
            </List>
          </VStack>
        ) : null}

        <Divider />
        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button
            href="/s/practice"
            variant="secondary"
            icon={<ArrowLeft size={16} aria-hidden="true" />}
            label={t('backToPractice')}
          />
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
  const canCheck = isAnswered(draft);

  const check = () => {
    if (hasAnswer || !canCheck) return;
    const outcome = checkShown(question, inputsFor(question, draft), byId, start.seed, start.rules);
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
    setSkipped((all) => all.filter((id) => id !== question.questionId));
    // A tiny tap on phones that vibrate, for a right answer (D-159).
    if (result.isCorrect) haptic(10);
    // Enter again goes on: the same button now says "Next question".
    requestAnimationFrame(() => primary.current?.focus());
  };

  const next = () => (isLast ? end() : setIndex(index + 1));

  const skip = () => {
    setSkipped((all) => (all.includes(question.questionId) ? all : [...all, question.questionId]));
    if (isLast) {
      // Nothing after it: the session ends here, as Finish would.
      end(question.questionId);
    } else {
      setIndex(index + 1);
    }
  };

  // Ending early asks first; ending on the last answered question does not.
  const askToEnd = () => (answered.length === questions.length ? end() : setIsConfirmingEnd(true));

  return (
    <VStack gap={6}>
      {/* Where the student is: the bar's own label is the "Question 3 of 20"
          line, so the count is said once and the bar is named by it. */}
      <ProgressBar
        label={t('questionOf', {
          number: index + 1,
          count: questions.length,
          section: t(`typeName.${question.type}`),
        })}
        value={answered.length + skippedOpen.length}
        max={questions.length}
      />

      {/* Next slides the new question in from the right, Previous from the
          left (D-156). Enter-only: the old card goes at once, so nothing
          waits on the animation. */}
      <div
        key={question.questionId}
        className={direction.current === 'back' ? 'motion-step-back' : 'motion-step-forward'}
      >
        <QuestionCard
          question={question}
          draft={draft}
          onDraft={setDraft}
          isBusy={false}
          onEnter={check}
        />
      </div>

      <VStack gap={4}>
        <Divider />
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Button variant="secondary" label={t('endPractice')} onClick={askToEnd} />
          <StackItem size="fill">
            <Text type="supporting" color="secondary">
              {t('sessionScore', {
                correct: answered.filter((entry) => entry.result?.isCorrect).length,
                count: answered.length,
              })}
            </Text>
          </StackItem>
          <HStack gap={2} vAlign="center" wrap="wrap">
            {index > 0 ? (
              <Button variant="ghost" label={t('previous')} onClick={() => setIndex(index - 1)} />
            ) : null}
            {hasAnswer ? null : <Button variant="secondary" label={t('skip')} onClick={skip} />}
            <Button
              ref={primary}
              variant="primary"
              label={hasAnswer ? (isLast ? t('finish') : t('nextQuestion')) : t('checkAnswer')}
              onClick={hasAnswer ? next : check}
              isDisabled={!hasAnswer && !canCheck}
            />
          </HStack>
        </HStack>
      </VStack>

      <AlertDialog
        isOpen={isConfirmingEnd}
        onOpenChange={setIsConfirmingEnd}
        title={t('endTitle')}
        description={
          answered.length === 0
            ? t('endBodyNothing')
            : t('endBody', {answered: answered.length, count: questions.length})
        }
        actionLabel={t('endPractice')}
        actionVariant="primary"
        cancelLabel={t('keepGoing')}
        onAction={() => end()}
      />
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
