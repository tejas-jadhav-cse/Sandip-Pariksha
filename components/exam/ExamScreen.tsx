'use client';

import {type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {useFormatter, useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {useAnnounce} from '@astryxdesign/core/hooks';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import {monogram} from '@/lib/monogram';
import {AnswerArea} from './AnswerArea';
import styles from './Exam.module.css';
import {EXAM_LAYOUT, formatClock, paletteStatus} from './layout';
import {type IntegrityReport, enterFullscreen, isFullscreen, watchIntegrity} from './integrity';
import {Palette, type PaletteCounts, type PaletteEntry} from './Palette';
import {questionLabel, tallyPaper} from './progress';
import {SubmitDialog} from './SubmitDialog';
import {crossedMark, submitRetryDelay} from './timing';
import {
  type ExamAnswer,
  type ExamBrandView,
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
 *
 * The paper is made `inert` — not only blurred — whenever the student may not
 * write: out of full screen, paused by the teacher, or being handed in. A
 * blur alone still let the keyboard type into it.
 */

/** Q4 allows two selections, Q5 three; nothing else is limited. */
function limitFor(question: ExamQuestionView): number | null {
  if (question.type === 'MCQ2') return 2;
  if (question.type === 'MCQ3') return 3;
  return null;
}

type SubmitState = 'idle' | 'submitting' | 'failed';

export function ExamScreen({
  paper,
  brand,
  live,
}: {
  paper: ExamPaperView;
  brand: ExamBrandView;
  /** Set only for a live exam: the socket that carries a teacher's orders. */
  live?: {liveExamId: string; realtimeUrl: string} | null;
}) {
  const t = useTranslations('exam');
  const format = useFormatter();
  const router = useRouter();
  const announce = useAnnounce();

  const [sectionIndex, setSectionIndex] = useState(0);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>(() => initialAnswers(paper));
  const [marked, setMarked] = useState<Record<string, boolean>>(() => initialMarks(paper));
  const [visited, setVisited] = useState<Record<string, boolean>>(() => initialVisited(paper));
  const [confirming, setConfirming] = useState(false);
  const [warning, setWarning] = useState<{number: number; at: Date} | null>(null);
  const [outOfFullscreen, setOutOfFullscreen] = useState(false);
  const [submitState, setSubmitState] = useState<SubmitState>('idle');
  const [pasteHint, setPasteHint] = useState(false);
  const [timeMark, setTimeMark] = useState<number | null>(null);

  // In a live exam a teacher can move the deadline, so it is state rather
  // than a fixed prop — and the server's time is read again with it, because
  // a clock corrected by one and not the other drifts.
  const [clock, setClock] = useState({deadlineAt: paper.deadlineAt, serverNow: paper.serverNow});
  const [notice, setNotice] = useState<{id: number; text: string} | null>(null);
  const [paused, setPaused] = useState(false);

  const section = paper.sections[sectionIndex]!;
  const question = section.questions[questionIndex]!;
  const key = question.questionId;
  const submitting = submitState === 'submitting';

  const leave = useCallback(
    () => router.replace(`/s/result/${paper.attemptId}`),
    [router, paper.attemptId],
  );

  const {state, savedAt, save, flush, report, submit} = useExamSync({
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

  const countdown = useCountdown(clock.deadlineAt, clock.serverNow, paused);

  // --- Submitting ----------------------------------------------------------
  //
  // One submit at a time. A failure is said out loud and tried again with a
  // growing wait (2 s, 4 s … 30 s); the answers are saved either way and the
  // server ends the paper at its deadline regardless.
  const inFlight = useRef(false);
  const failures = useRef(0);

  const finish = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitState('submitting');
    await flush();
    const ok = await submit();
    inFlight.current = false;
    if (ok) {
      leave();
      return;
    }
    failures.current += 1;
    setSubmitState('failed');
  }, [flush, submit, leave]);

  useEffect(() => {
    if (submitState !== 'failed') return;
    const id = window.setTimeout(() => void finish(), submitRetryDelay(failures.current));
    return () => window.clearTimeout(id);
  }, [submitState, finish]);

  // The server ends the paper too, but a student watching the clock hit zero
  // should see it happen rather than sit in front of a dead screen. Once:
  // retries after that are the backoff's, never a loop. A paused exam's clock
  // does not move, so it never reaches zero here (spec §15 `exam:pause`).
  const timedOut = useRef(false);
  useEffect(() => {
    if (countdown === 0 && !paused && !timedOut.current) {
      timedOut.current = true;
      void finish();
    }
  }, [countdown, paused, finish]);

  // Ten, five and one minute left: said on the screen and to a screen reader.
  const lastCountdown = useRef<number | null>(countdown);
  useEffect(() => {
    const mark = crossedMark(lastCountdown.current, countdown);
    lastCountdown.current = countdown;
    if (mark === null) return;
    const minutes = Math.round(mark / 60);
    setTimeMark(minutes);
    announce(t('timeMark', {minutes}), 'assertive');
    const id = window.setTimeout(() => setTimeMark(null), 10_000);
    return () => window.clearTimeout(id);
  }, [countdown, announce, t]);

  // --- The live exam ---------------------------------------------------------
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
    onMessage: useCallback((text: string) => setNotice({id: Date.now(), text}), []),
    onPaused: useCallback((value: boolean) => setPaused(value), []),
    // The teacher ended it, forced this paper in, or removed the student.
    // Their answers are already saved; the result page says what happened.
    onClosed: useCallback(
      (ended: {resultUrl: string | null}) => {
        inFlight.current = true;
        setSubmitState('submitting');
        void flush().finally(() =>
          router.replace(ended.resultUrl ?? `/s/result/${paper.attemptId}`),
        );
      },
      [flush, router, paper.attemptId],
    ),
  });

  // --- Integrity (spec §11) --------------------------------------------------
  useEffect(() => {
    if (!paper.settings.integrity) return;

    const onEvent = (event: IntegrityReport) => {
      if (event.type === 'PASTE') setPasteHint(true);
      void (async () => {
        const outcome = await report(event);
        if (!outcome) return;
        if (outcome.autoSubmitted) {
          leave();
          return;
        }
        if (outcome.warnings > 0 && WARNING_KINDS.includes(event.type) && !event.durationMs) {
          setWarning({number: outcome.warnings, at: new Date()});
        }
      })();
    };

    // A reload lands here without full screen, and the browser will not
    // grant it without a click. Blur the paper and ask, the same as leaving
    // full screen, but without a warning: a reload is a reconnect, which the
    // server already records.
    setOutOfFullscreen(!isFullscreen());

    return watchIntegrity({
      onEvent,
      onFullscreen: (full) => setOutOfFullscreen(!full),
    });
  }, [paper.settings.integrity, report, leave]);

  // A warning is read, then it goes: ten seconds after the student is back
  // in full screen, or at once with Dismiss.
  useEffect(() => {
    if (!warning || outOfFullscreen) return;
    const id = window.setTimeout(() => setWarning(null), 10_000);
    return () => window.clearTimeout(id);
  }, [warning, outOfFullscreen]);

  useEffect(() => {
    if (!pasteHint) return;
    const id = window.setTimeout(() => setPasteHint(false), 5_000);
    return () => window.clearTimeout(id);
  }, [pasteHint]);

  // --- Answering and moving ---------------------------------------------------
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

  const isLast =
    sectionIndex === paper.sections.length - 1 && questionIndex === section.questions.length - 1;

  const next = () => {
    if (questionIndex < section.questions.length - 1) go(sectionIndex, questionIndex + 1);
    else if (sectionIndex < paper.sections.length - 1) go(sectionIndex + 1, 0);
    else {
      // The last question: there is nowhere further, so the review of the
      // whole paper is the next step.
      go(sectionIndex, questionIndex);
      setConfirming(true);
    }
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

  const isMarked = marked[key] ?? false;
  const markAndNext = () => {
    const now = !isMarked;
    setMarked((all) => ({...all, [key]: now}));
    for (const id of bankIdsOf(question)) save({questionId: id, markedReview: now, visited: true});
    next();
  };

  // --- What the screen shows ---------------------------------------------------
  const answer = answers[key] ?? emptyAnswer(question);
  const shortAttempt = paper.rules.shortAttempt;

  const counts = useMemo(
    () => countSection(section.questions, answers, marked, visited),
    [section, answers, marked, visited],
  );
  const whole = useMemo(
    () => tallyPaper(paper.sections, answers, marked, visited, shortAttempt),
    [paper.sections, answers, marked, visited, shortAttempt],
  );
  const here = whole.sections[sectionIndex]!;

  const optionsInPart = section.code.startsWith('Q8') ? section.questions.length : 0;
  const label = questionLabel(section.code, questionIndex, optionsInPart);
  const heading =
    label.option === null
      ? t('questionNumber', {number: label.number})
      : t('questionOption', {number: label.number, option: label.option});

  const entries: PaletteEntry[] = section.questions.map((entry, index) => {
    const own = questionLabel(section.code, index, optionsInPart);
    return {
      label: own.short,
      name:
        own.option === null
          ? own.number
          : t('optionName', {number: own.number, option: own.option}),
      status: paletteStatus({
        answered: isAnswered(answers[entry.questionId] ?? {kind: 'none'}),
        markedReview: marked[entry.questionId] ?? false,
        visited: visited[entry.questionId] ?? false,
      }),
      isCurrent: index === questionIndex,
    };
  });

  const low = countdown !== null && countdown <= EXAM_LAYOUT.clockWarningSeconds;
  const blocked = outOfFullscreen || paused || submitting;
  const at = (value: Date | number) => format.dateTime(value, {hour: 'numeric', minute: '2-digit'});

  // Q7: a sixth answer is not a sixth mark (spec §9.2), and the student is
  // told so before they spend the time writing it.
  const shortCountNote =
    section.code === 'Q7' &&
    here.required < section.questions.length &&
    (here.answered > here.required || (here.answered === here.required && !isAnswered(answer)))
      ? paper.rules.q7Counted === 'BEST'
        ? t('shortExtraBest', {count: here.required, answered: here.answered})
        : t('shortExtraFirst', {count: here.required, answered: here.answered})
      : null;

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = paper.sections.length - 1;
    const target =
      event.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (target === null) return;
    event.preventDefault();
    go(target, 0);
    document.getElementById(tabId(paper.sections[target]!.code))?.focus();
  };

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
          {brand.logoPath ? (
            // A plain <img>: the logo may be an https URL the image optimiser
            // has not been told about (BrandMark does the same).
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brand.logoPath} alt="" className={styles.logo} />
          ) : (
            <span className={styles.monogram} aria-hidden="true">
              {monogram(brand.appName)}
            </span>
          )}
          <div className={styles.brandText}>
            <div className={styles.barTitle}>{paper.subject}</div>
            <div className={styles.barSub}>
              {t('paperLine', {
                title: paper.title,
                marks: paper.totalMarks,
                college: brand.collegeName,
              })}
            </div>
          </div>
        </div>

        <div className={styles.who}>
          <div className={styles.whoText}>
            <div className={styles.whoName}>{paper.student.name}</div>
            <div className={styles.barSub}>{t('prn', {prn: paper.student.prn})}</div>
            <div className={styles.barSub} data-testid="save-status">
              {state === 'saving'
                ? t('saving')
                : connectionLost
                  ? t('notSavedYet')
                  : savedAt !== null
                    ? t('allSaved', {at: at(savedAt)})
                    : t('autosaveOn')}
            </div>
          </div>
          {countdown === null ? null : (
            <div className={`${styles.clock} ${low ? styles.clockLow : ''}`} role="timer">
              <div className={styles.clockLabel}>{t('timeLeft')}</div>
              <div className={styles.clockValue}>{formatClock(countdown)}</div>
            </div>
          )}
        </div>
      </header>

      {submitState === 'failed' ? (
        <Banner
          container="section"
          status="error"
          role="alert"
          collapsible={false}
          title={t('submitFailed')}
          endContent={
            <Button
              size="sm"
              variant="secondary"
              label={t('submitRetryNow')}
              onClick={() => void finish()}
            />
          }
        />
      ) : null}

      {paused ? (
        <Banner
          container="section"
          status="info"
          role="status"
          collapsible={false}
          title={t('pausedNotice', {time: formatClock(countdown ?? 0)})}
        />
      ) : null}

      {outOfFullscreen ? (
        <Banner
          container="section"
          status="warning"
          role="alert"
          collapsible={false}
          title={warning ? warningText(t, paper, warning, at) : t('notFullscreen')}
          description={warning ? t('notFullscreen') : undefined}
          endContent={
            <Button
              size="sm"
              variant="primary"
              label={t('backToFullScreen')}
              onClick={() => void enterFullscreen()}
            />
          }
        />
      ) : warning ? (
        <Banner
          key={`${warning.number}-${warning.at.getTime()}`}
          container="section"
          status="warning"
          role="alert"
          collapsible={false}
          title={warningText(t, paper, warning, at)}
          isDismissable
          dismissLabel={t('dismissNotice')}
          onDismiss={() => setWarning(null)}
        />
      ) : null}

      {timeMark !== null ? (
        <Banner
          container="section"
          status="warning"
          collapsible={false}
          title={t('timeMark', {minutes: timeMark})}
        />
      ) : null}

      {/* Saves are failing (the server is restarting, the network dropped):
          the answers are in this browser's buffer and go up on the next
          successful save, which also clears this bar (Phase 2 G5 drills). */}
      {connectionLost ? (
        <Banner
          container="section"
          status="warning"
          role="status"
          collapsible={false}
          title={t('offlineNotice')}
        />
      ) : null}

      {pasteHint ? (
        <Banner
          container="section"
          status="info"
          role="status"
          collapsible={false}
          title={t('pasteOff')}
        />
      ) : null}

      {notice ? (
        <Banner
          key={notice.id}
          container="section"
          status="info"
          role="status"
          collapsible={false}
          title={t('fromTeacher', {text: notice.text})}
          isDismissable
          dismissLabel={t('dismissNotice')}
          onDismiss={() => setNotice(null)}
        />
      ) : null}

      {/* Everything the student writes in. Inert, not just blurred, while
          they may not write: a blur alone still took keystrokes. */}
      <div
        className={`${styles.paperArea} ${outOfFullscreen || paused ? styles.blurred : ''}`}
        inert={blocked || undefined}
      >
        <div className={styles.tabs} role="tablist" aria-label={t('sectionsLabel')}>
          {paper.sections.map((entry, index) => {
            const tally = whole.sections[index]!;
            const on = index === sectionIndex;
            return (
              <Tooltip key={entry.code} content={t(`sectionName.${entry.code}`)} placement="below">
                <button
                  id={tabId(entry.code)}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-controls={PANEL_ID}
                  tabIndex={on ? 0 : -1}
                  className={`${styles.tab} ${on ? styles.tabOn : ''}`}
                  onClick={() => go(index, 0)}
                  onKeyDown={(event) => onTabKey(event, index)}
                >
                  {entry.code}
                  <span className={styles.tabCount}>
                    {Math.min(tally.answered, tally.required)}/{tally.required}
                  </span>
                </button>
              </Tooltip>
            );
          })}
        </div>

        <div className={styles.body}>
          <main
            className={styles.main}
            id={PANEL_ID}
            role="tabpanel"
            aria-labelledby={tabId(section.code)}
          >
            <div className={styles.questionHead}>
              <div className={styles.questionTitle}>
                {/* The heading of the screen: it is what the student is on. */}
                <h1 className={styles.questionNumber}>{heading}</h1>
                <span className={styles.questionType}>{t(`sectionName.${section.code}`)}</span>
              </div>
              <span className={styles.marksPill}>{t('marks', {marks: question.marks})}</span>
            </div>

            <div className={styles.questionBody}>
              {section.code === 'Q7' ? (
                <div className={styles.hint}>
                  {here.required < section.questions.length
                    ? t('attemptedOfAny', {
                        attempted: here.answered,
                        shown: section.questions.length,
                        count: here.required,
                      })
                    : t('attemptedOf', {
                        attempted: here.answered,
                        shown: section.questions.length,
                      })}
                </div>
              ) : null}

              {shortCountNote ? (
                <Banner status="warning" collapsible={false} title={shortCountNote} />
              ) : null}

              {question.orGroup !== null && section.questions.length > 1 ? (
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
                onEnter={next}
                limit={limitFor(question)}
                isDisabled={submitting}
              />

              {question.type === 'SHORT' ? (
                <div className={styles.hint}>
                  {here.required < section.questions.length
                    ? t('shortHintAny', {count: here.required, shown: section.questions.length})
                    : t('shortHint')}
                </div>
              ) : question.type === 'CODE' ? (
                <div className={styles.hint}>
                  {section.questions.length > 1 ? t('codeHintOr') : t('codeHint')}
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
                  {isMarked ? t('unmarkAndNext') : t('markAndNext')}
                </button>
                <button
                  type="button"
                  className={styles.action}
                  onClick={clear}
                  disabled={submitting}
                >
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
                  {isLast ? t('saveAndReview') : t('saveAndNext')}
                </button>
              </div>
            </footer>
          </main>

          <Palette
            sectionLabel={`${section.code} · ${t(`sectionName.${section.code}`)}`}
            entries={entries}
            counts={counts}
            whole={{
              answered: whole.answered,
              notAnswered: whole.notAnswered,
              notVisited: whole.notVisited,
            }}
            onGo={(index) => go(sectionIndex, index)}
            onSubmit={() => setConfirming(true)}
            isDisabled={submitting}
          />
        </div>
      </div>

      {confirming ? (
        <SubmitDialog
          tally={whole}
          saving={state === 'saving' || state === 'offline'}
          submitState={submitState}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void finish()}
        />
      ) : null}
    </div>
  );
}

const PANEL_ID = 'exam-question-panel';
const tabId = (code: string) => `exam-tab-${code}`;

const WARNING_KINDS: IntegrityReport['type'][] = [
  'FULLSCREEN_EXIT',
  'TAB_SWITCH',
  'WINDOW_BLUR',
  'DEVTOOLS',
];

/** "Warning 1 of 3 …", in the exam's own terms (its limit, its rule). */
function warningText(
  t: ReturnType<typeof useTranslations<'exam'>>,
  paper: ExamPaperView,
  warning: {number: number; at: Date},
  at: (value: Date) => string,
): string {
  const values = {number: warning.number, limit: paper.settings.warningLimit, at: at(warning.at)};
  return paper.settings.autoSubmitOnLimit
    ? t('warningBannerSubmit', values)
    : t('warningBannerReport', values);
}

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

export {isFullscreen};
