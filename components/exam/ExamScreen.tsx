'use client';

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AnswerArea} from './AnswerArea';
import styles from './Exam.module.css';
import {EXAM_LAYOUT, formatClock, paletteStatus} from './layout';
import {type IntegrityReport, enterFullscreen, isFullscreen, watchIntegrity} from './integrity';
import {Palette, type PaletteCounts, type PaletteEntry} from './Palette';
import {SubmitDialog} from './SubmitDialog';
import {
  type ExamAnswer,
  type ExamPaperView,
  type ExamQuestionView,
  bankIdsOf,
  emptyAnswer,
  isAnswered,
  toSavedAnswers,
} from './types';
import {useCountdown, useExamSync} from './useExamSync';
import {useLiveExam} from './useLiveExam';

/**
 * The board-style exam screen (spec §10, design/ExamScreen.dc.html).
 *
 * The whole paper is in memory. A student moving from Q1.3 to Q7.6 and back
 * should never wait for a request, and an exam hall's network is the last
 * thing worth depending on — so the only things that cross the wire during a
 * paper are saves, integrity events and the submit.
 *
 * Nothing in this component knows an answer. The verdict does not exist until
 * the paper is submitted and `finishAttempt` has run (spec §8.3).
 */

/** Q4 allows two selections, Q5 three; nothing else is limited. */
function limitFor(question: ExamQuestionView): number | null {
  if (question.type === 'MCQ2') return 2;
  if (question.type === 'MCQ3') return 3;
  return null;
}

export function ExamScreen({
  paper,
  live,
}: {
  paper: ExamPaperView;
  /** Set only for a live exam: the socket that carries a teacher's orders. */
  live?: {liveExamId: string; realtimeUrl: string} | null;
}) {
  const t = useTranslations('exam');
  const router = useRouter();

  const [sectionIndex, setSectionIndex] = useState(0);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>(() => initialAnswers(paper));
  const [marked, setMarked] = useState<Record<string, boolean>>(() => initialMarks(paper));
  const [visited, setVisited] = useState<Record<string, boolean>>(() => initialVisited(paper));
  const [confirming, setConfirming] = useState(false);
  const [warningText, setWarningText] = useState<string | null>(null);
  const [outOfFullscreen, setOutOfFullscreen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // In a live exam a teacher can move the deadline, so it is state rather
  // than a fixed prop — and the server's time is read again with it, because
  // a clock corrected by one and not the other drifts.
  const [clock, setClock] = useState({deadlineAt: paper.deadlineAt, serverNow: paper.serverNow});
  const [notice, setNotice] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);

  const section = paper.sections[sectionIndex]!;
  const question = section.questions[questionIndex]!;
  const key = question.questionId;

  const leave = useCallback(
    () => router.replace(`/s/result/${paper.attemptId}`),
    [router, paper.attemptId],
  );

  const {state, save, flush, report, submit} = useExamSync({
    attemptId: paper.attemptId,
    onClosed: leave,
  });

  // "Connection lost" from the first failed save until one succeeds — not
  // just while the state says offline, which blinks to "saving" on every
  // retry (Phase 2 G5 drills).
  const [connectionLost, setConnectionLost] = useState(false);
  useEffect(() => {
    if (state === 'offline') setConnectionLost(true);
    else if (state === 'idle' || state === 'closed') setConnectionLost(false);
  }, [state]);

  // How long this question has been on the screen (spec §10.2).
  const shownAt = useRef(Date.now());
  const spend = useCallback(() => {
    const seconds = Math.round((Date.now() - shownAt.current) / 1000);
    shownAt.current = Date.now();
    return seconds;
  }, []);

  const countdown = useCountdown(clock.deadlineAt, clock.serverNow);

  const finish = useCallback(async () => {
    setSubmitting(true);
    await flush();
    const ok = await submit();
    if (ok) leave();
    else setSubmitting(false);
  }, [flush, submit, leave]);

  // The server ends the paper too, but a student watching the clock hit zero
  // should see it happen rather than sit in front of a dead screen. A paused
  // exam is the one case where zero is not the end (spec §15 `exam:pause`).
  useEffect(() => {
    if (countdown === 0 && !submitting && !paused) void finish();
  }, [countdown, submitting, paused, finish]);

  // The live-exam socket: progress out, a teacher's orders in (spec §15).
  const answersRef = useRef(answers);
  answersRef.current = answers;

  useLiveExam({
    liveExamId: live?.liveExamId ?? null,
    realtimeUrl: live?.realtimeUrl ?? '',
    progress: useCallback(() => {
      const all = paper.sections.flatMap((entry) => entry.questions);
      return {
        answered: all.filter((q) => isAnswered(answersRef.current[q.questionId] ?? {kind: 'none'}))
          .length,
        total: all.length,
        fullscreen: isFullscreen(),
      };
    }, [paper.sections]),
    onDeadline: useCallback((deadlineAt: string, serverNow: string) => {
      setClock({deadlineAt, serverNow});
    }, []),
    onMessage: useCallback((text: string) => setNotice(text), []),
    onPaused: useCallback((value: boolean) => setPaused(value), []),
    // The teacher ended it, forced this paper in, or removed the student.
    // Their answers are already saved; the screen follows the server.
    onClosed: useCallback(
      (ended: {resultUrl: string | null}) => {
        setSubmitting(true);
        void flush().finally(() => router.replace(ended.resultUrl ?? '/s'));
      },
      [flush, router],
    ),
  });

  // Integrity, when the paper asks for it (spec §11). Off by default on a
  // practice mock; M9 turns it on for live exams.
  useEffect(() => {
    if (!paper.settings.integrity) return;

    const onEvent = (event: IntegrityReport) => {
      void (async () => {
        const outcome = await report(event);
        if (!outcome) return;
        if (outcome.autoSubmitted) {
          leave();
          return;
        }
        if (outcome.warnings > 0 && WARNING_KINDS.includes(event.type)) {
          setWarningText(
            t('warningBanner', {
              number: outcome.warnings,
              limit: paper.settings.warningLimit,
              at: new Date().toLocaleTimeString(),
            }),
          );
        }
      })();
    };

    // A reload lands here without full screen, and the browser will not
    // grant it without a click (TODO.md, closed in Phase 2 G1). Blur the paper
    // and ask, the same as leaving full screen, but without a warning: a
    // reload is a reconnect, which the server already records.
    setOutOfFullscreen(!isFullscreen());

    return watchIntegrity({
      onEvent,
      onFullscreen: (full) => setOutOfFullscreen(!full),
    });
  }, [paper.settings.integrity, paper.settings.warningLimit, report, leave, t]);

  const setAnswer = (next: ExamAnswer) => {
    setAnswers((all) => ({...all, [key]: next}));
    setVisited((all) => ({...all, [key]: true}));

    for (const entry of toSavedAnswers(question, next)) {
      save({
        questionId: entry.questionId,
        answer: entry.answer,
        visited: true,
        markedReview: marked[key] ?? false,
      });
    }
  };

  const go = (nextSection: number, nextQuestion: number) => {
    const seconds = spend();
    if (seconds > 0) {
      for (const id of bankIdsOf(question)) {
        save({questionId: id, visited: true, timeSpentS: seconds});
      }
    }
    setSectionIndex(nextSection);
    setQuestionIndex(nextQuestion);

    const landing = paper.sections[nextSection]?.questions[nextQuestion];
    if (landing) setVisited((all) => ({...all, [landing.questionId]: true}));
  };

  const next = () => {
    if (questionIndex < section.questions.length - 1) go(sectionIndex, questionIndex + 1);
    else if (sectionIndex < paper.sections.length - 1) go(sectionIndex + 1, 0);
    else go(sectionIndex, questionIndex);
  };

  const previous = () => {
    if (questionIndex > 0) go(sectionIndex, questionIndex - 1);
    else if (sectionIndex > 0) {
      const above = paper.sections[sectionIndex - 1]!;
      go(sectionIndex - 1, above.questions.length - 1);
    }
  };

  const clear = () => {
    const blank = emptyAnswer(question);
    setAnswers((all) => ({...all, [key]: blank}));
    for (const entry of toSavedAnswers(question, {kind: 'none'})) {
      save({questionId: entry.questionId, answer: {kind: 'none'}, visited: true});
    }
  };

  const markAndNext = () => {
    const now = !(marked[key] ?? false);
    setMarked((all) => ({...all, [key]: now}));
    for (const id of bankIdsOf(question)) save({questionId: id, markedReview: now, visited: true});
    next();
  };

  const answer = answers[key] ?? emptyAnswer(question);
  const counts = useMemo(
    () => countSection(section.questions, answers, marked, visited),
    [section, answers, marked, visited],
  );
  const whole = useMemo(
    () => countWhole(paper, answers, marked, visited),
    [paper, answers, marked, visited],
  );

  const entries: PaletteEntry[] = section.questions.map((entry, index) => ({
    label: labelFor(section.code, entry, index),
    status: paletteStatus({
      answered: isAnswered(answers[entry.questionId] ?? {kind: 'none'}),
      markedReview: marked[entry.questionId] ?? false,
      visited: visited[entry.questionId] ?? false,
    }),
    isCurrent: index === questionIndex,
  }));

  const low = countdown !== null && countdown <= EXAM_LAYOUT.clockWarningSeconds;

  return (
    <div
      className={styles.shell}
      style={
        {
          '--exam-top-bar': `${EXAM_LAYOUT.topBarHeight}px`,
          '--exam-warning-bar': `${EXAM_LAYOUT.warningBarHeight}px`,
          '--exam-section-tabs': `${EXAM_LAYOUT.sectionTabsHeight}px`,
          '--exam-palette-width': `${EXAM_LAYOUT.paletteWidth}px`,
          '--exam-palette-columns': EXAM_LAYOUT.paletteColumns,
          '--exam-control-height': `${EXAM_LAYOUT.controlHeight}px`,
          '--exam-footer-button': `${EXAM_LAYOUT.footerButtonHeight}px`,
          '--exam-editor-height': `${EXAM_LAYOUT.editorHeight}px`,
        } as React.CSSProperties
      }
    >
      <header className={styles.topBar}>
        <div className={styles.brand}>
          <div className={styles.logoSlot} aria-hidden="true">
            Logo
          </div>
          <div style={{lineHeight: 1.25, minWidth: 0}}>
            <div className={styles.barTitle}>{paper.subject}</div>
            <div className={styles.barSub}>
              {t('paperLine', {title: paper.title, marks: paper.totalMarks})}
            </div>
          </div>
        </div>

        <div className={styles.who}>
          <div className={styles.whoText}>
            <div style={{fontWeight: 'var(--font-weight-semibold)'}}>{paper.student.name}</div>
            <div className={styles.barSub}>{t('prn', {prn: paper.student.prn})}</div>
          </div>
          <div className={styles.photoSlot} aria-hidden="true">
            Photo
          </div>
          {countdown === null ? null : (
            <div
              className={`${styles.clock} ${low ? styles.clockLow : ''}`}
              role="timer"
              aria-label={t('timeLeft')}
            >
              <div className={styles.clockLabel}>{t('timeLeft')}</div>
              <div className={styles.clockValue}>{formatClock(countdown)}</div>
            </div>
          )}
        </div>
      </header>

      {warningText || outOfFullscreen ? (
        <div className={styles.warning} role="alert">
          <span>{warningText ?? t('notFullscreen')}</span>
          {outOfFullscreen ? (
            <button
              type="button"
              className={styles.warningButton}
              onClick={() => void enterFullscreen()}
            >
              {t('backToFullScreen')}
            </button>
          ) : null}
        </div>
      ) : null}

      {paused ? (
        <div className={styles.notice} role="status">
          <span>{t('pausedNotice')}</span>
        </div>
      ) : null}

      {/* Saves are failing (the server is restarting, the network dropped):
          the answers are in this browser's buffer and go up on the next
          successful save, which also clears this bar (Phase 2 G5 drills). */}
      {connectionLost ? (
        <div className={styles.notice} role="status">
          <span>{t('offlineNotice')}</span>
        </div>
      ) : null}

      {notice ? (
        <div className={styles.notice} role="status">
          <span>{t('fromTeacher', {text: notice})}</span>
          <button type="button" className={styles.warningButton} onClick={() => setNotice(null)}>
            {t('dismissNotice')}
          </button>
        </div>
      ) : null}

      <nav className={styles.tabs} aria-label={t('sectionsLabel')}>
        {paper.sections.map((entry, index) => {
          const answeredHere = entry.questions.filter((q) =>
            isAnswered(answers[q.questionId] ?? {kind: 'none'}),
          ).length;
          return (
            <button
              key={entry.code}
              type="button"
              className={`${styles.tab} ${index === sectionIndex ? styles.tabOn : ''}`}
              aria-current={index === sectionIndex ? 'true' : undefined}
              onClick={() => go(index, 0)}
            >
              {entry.code}
              <span className={styles.tabCount}>
                {answeredHere}/{entry.questions.length}
              </span>
            </button>
          );
        })}
      </nav>

      <div className={`${styles.body} ${outOfFullscreen ? styles.blurred : ''}`}>
        <main className={styles.main}>
          <div className={styles.questionHead}>
            <div style={{display: 'flex', alignItems: 'baseline', gap: 'var(--spacing-3)'}}>
              {/* The heading of the screen: it is what the student is on. */}
              <h1 className={styles.questionNumber}>
                {t('questionNumber', {number: labelFor(section.code, question, questionIndex)})}
              </h1>
              <span style={{color: 'var(--color-text-secondary)'}}>{section.name}</span>
            </div>
            <span className={styles.marksPill}>{t('marks', {marks: question.marks})}</span>
          </div>

          <div className={styles.questionBody}>
            {section.code === 'Q7' ? (
              <div className={styles.hint}>
                {t('attemptedOf', {
                  attempted: section.questions.filter((q) =>
                    isAnswered(answers[q.questionId] ?? {kind: 'none'}),
                  ).length,
                  shown: section.questions.length,
                })}
              </div>
            ) : null}

            {question.orGroup !== null ? (
              <OrSwitch
                options={section.questions.length}
                current={questionIndex}
                onPick={(index) => go(sectionIndex, index)}
              />
            ) : null}

            <p className={styles.questionText}>{question.body}</p>

            <AnswerArea
              question={question}
              answer={answer}
              onAnswer={setAnswer}
              limit={limitFor(question)}
              isDisabled={submitting}
            />

            {question.type === 'SHORT' || question.type === 'CODE' ? (
              <div className={styles.hint}>
                {question.type === 'CODE' ? t('codeHint') : t('shortHint')}
              </div>
            ) : null}
          </div>

          <footer className={styles.footer}>
            <div className={styles.footerGroup}>
              <button
                type="button"
                className={`${styles.action} ${styles.actionMark}`}
                onClick={markAndNext}
                disabled={submitting}
              >
                {t('markAndNext')}
              </button>
              <button type="button" className={styles.action} onClick={clear} disabled={submitting}>
                {t('clearResponse')}
              </button>
            </div>
            <div className={styles.footerGroup}>
              <button
                type="button"
                className={styles.action}
                onClick={previous}
                disabled={submitting || (sectionIndex === 0 && questionIndex === 0)}
              >
                {t('previous')}
              </button>
              <button
                type="button"
                className={`${styles.action} ${styles.actionSave}`}
                onClick={next}
                disabled={submitting}
              >
                {t('saveAndNext')}
              </button>
            </div>
          </footer>
        </main>

        <Palette
          sectionLabel={`${section.code} · ${section.name}`}
          entries={entries}
          counts={counts}
          whole={whole}
          onGo={(index) => go(sectionIndex, index)}
          onSubmit={() => setConfirming(true)}
          isDisabled={submitting}
        />
      </div>

      {confirming ? (
        <SubmitDialog
          paper={paper}
          answers={answers}
          marked={marked}
          saving={state === 'saving' || state === 'offline'}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void finish()}
        />
      ) : null}
    </div>
  );
}

const WARNING_KINDS: IntegrityReport['type'][] = [
  'FULLSCREEN_EXIT',
  'TAB_SWITCH',
  'WINDOW_BLUR',
  'DEVTOOLS',
];

function OrSwitch({
  options,
  current,
  onPick,
}: {
  options: number;
  current: number;
  onPick: (index: number) => void;
}) {
  const t = useTranslations('exam');
  return (
    <div className={styles.orSwitch}>
      {Array.from({length: options}, (_, index) => (
        <button
          key={index}
          type="button"
          className={`${styles.orOption} ${index === current ? styles.orOptionOn : ''}`}
          aria-pressed={index === current}
          onClick={() => onPick(index)}
        >
          {index === 0 ? t('optionOne') : t('optionTwo')}
        </button>
      ))}
    </div>
  );
}

/** Q8's parts are 8A and 8B; everything else is 1, 2, 3 … */
function labelFor(code: string, question: ExamQuestionView, index: number): string {
  if (code === 'Q8A' || code === 'Q8B') return code.slice(1);
  return String(index + 1);
}

function initialAnswers(paper: ExamPaperView): Record<string, ExamAnswer> {
  const out: Record<string, ExamAnswer> = {};
  for (const section of paper.sections) {
    for (const question of section.questions) {
      out[question.questionId] =
        question.answer.kind === 'none' ? emptyAnswer(question) : question.answer;
    }
  }
  return out;
}

function initialMarks(paper: ExamPaperView): Record<string, boolean> {
  return Object.fromEntries(
    paper.sections.flatMap((section) =>
      section.questions.map((question) => [question.questionId, question.markedReview]),
    ),
  );
}

function initialVisited(paper: ExamPaperView): Record<string, boolean> {
  return Object.fromEntries(
    paper.sections.flatMap((section) =>
      section.questions.map((question) => [question.questionId, question.visited]),
    ),
  );
}

function countSection(
  questions: readonly ExamQuestionView[],
  answers: Record<string, ExamAnswer>,
  marked: Record<string, boolean>,
  visited: Record<string, boolean>,
): PaletteCounts {
  const counts: PaletteCounts = {
    answered: 0,
    notAnswered: 0,
    notVisited: 0,
    marked: 0,
    answeredMarked: 0,
  };
  for (const question of questions) {
    counts[
      paletteStatus({
        answered: isAnswered(answers[question.questionId] ?? {kind: 'none'}),
        markedReview: marked[question.questionId] ?? false,
        visited: visited[question.questionId] ?? false,
      })
    ] += 1;
  }
  return counts;
}

function countWhole(
  paper: ExamPaperView,
  answers: Record<string, ExamAnswer>,
  marked: Record<string, boolean>,
  visited: Record<string, boolean>,
): {answered: number; notAnswered: number; notVisited: number} {
  let answered = 0;
  let notAnswered = 0;
  let notVisited = 0;

  for (const section of paper.sections) {
    for (const question of section.questions) {
      const hasAnswer = isAnswered(answers[question.questionId] ?? {kind: 'none'});
      // A marked question still counts as answered or not: the palette's
      // "whole paper" line is about what will be evaluated (spec §10.1).
      if (hasAnswer) answered += 1;
      else if (visited[question.questionId] || marked[question.questionId]) notAnswered += 1;
      else notVisited += 1;
    }
  }

  return {answered, notAnswered, notVisited};
}

export {isFullscreen};
