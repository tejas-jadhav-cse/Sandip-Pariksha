'use client';

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {useFormatter, useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {useAnnounce} from '@astryxdesign/core/hooks';
import {Spinner} from '@astryxdesign/core/Spinner';
import {
  BOARD_TAB_TITLE_KEYS,
  type BoardTab,
  answerBytes,
  boardTabs,
  boardVars,
  marksLine,
  rowColour,
} from './board';
import styles from './Board.module.css';
import {BoardHeader} from './BoardHeader';
import {BoardQuestions} from './BoardQuestions';
import {EXAM_LAYOUT, formatClock} from './layout';
import {type IntegrityReport, enterFullscreen, isFullscreen, watchIntegrity} from './integrity';
import {tallyPaper} from './progress';
import {SubmitDialog} from './SubmitDialog';
import {crossedMark, submitRetryDelay} from './timing';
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
 * The exam screen, laid out as the board's own exam client (owner, 20 Dec
 * 2026, from the MSBSHSE IT exam screenshots; spec §10). Mock papers and live
 * exams both use it.
 *
 * The blue band with the clocks; Seat No, Index No, Subject Code, Batch and
 * Paper ID under it; on the left the Status panel — a button per question
 * and a square per answer, red until answered and green once it is — and
 * Finish Exam; on the right the question tabs Q1 to Q8, each a scrolling list
 * of every question in it with Submit at the end.
 *
 * The board's client has no "mark for review", so neither does this screen.
 * Every answer is saved as it is written (spec §10.2); the board's per-tab
 * Submit sends anything still on its way and moves to the next tab.
 *
 * The whole paper is in memory. Nothing in this component knows an answer —
 * the verdict does not exist until the paper is submitted (spec §8.3).
 *
 * The paper is made `inert` — not only blurred — whenever the student may not
 * write: out of full screen, paused by the teacher, or being handed in.
 */

type SubmitState = 'idle' | 'submitting' | 'failed';

export function ExamScreen({
  paper,
  live,
}: {
  paper: ExamPaperView;
  /** Set only for a live exam: the socket that carries a teacher's orders. */
  live?: {liveExamId: string; realtimeUrl: string} | null;
}) {
  const t = useTranslations('exam');
  const tb = useTranslations('exam.board');
  const format = useFormatter();
  const router = useRouter();
  const announce = useAnnounce();

  const tabs = useMemo(() => boardTabs(paper.sections), [paper.sections]);
  const [tabIndex, setTabIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>(() => initialAnswers(paper));
  const [visited, setVisited] = useState<Record<string, boolean>>(() => initialVisited(paper));
  const [confirming, setConfirming] = useState(false);
  const [warning, setWarning] = useState<{number: number; at: Date} | null>(null);
  const [outOfFullscreen, setOutOfFullscreen] = useState(false);
  const [submitState, setSubmitState] = useState<SubmitState>('idle');
  const [pasteHint, setPasteHint] = useState(false);
  const [timeMark, setTimeMark] = useState<number | null>(null);
  const [tabSubmitted, setTabSubmitted] = useState<{id: number; code: string} | null>(null);

  // In a live exam a teacher can move the deadline, so it is state rather
  // than a fixed prop — and the server's time is read again with it, because
  // a clock corrected by one and not the other drifts.
  const [clock, setClock] = useState({deadlineAt: paper.deadlineAt, serverNow: paper.serverNow});
  const [notice, setNotice] = useState<{id: number; text: string} | null>(null);
  const [paused, setPaused] = useState(false);

  const tab = tabs[tabIndex]!;
  const submitting = submitState === 'submitting';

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

  // --- Time on each question (spec §10.2) ------------------------------------
  //
  // A whole tab is on the screen at once, so the question being worked on is
  // the one the student is typing or clicking in. Its time runs from then
  // until they move to another question, another tab, or hand the paper in.
  const current = useRef<ExamQuestionView | null>(null);
  const shownAt = useRef(Date.now());
  const recordTime = useCallback(() => {
    const seconds = Math.round((Date.now() - shownAt.current) / 1000);
    shownAt.current = Date.now();
    const question = current.current;
    if (!question || seconds <= 0) return;
    for (const id of bankIdsOf(question))
      save({questionId: id, visited: true, timeSpentS: seconds});
  }, [save]);

  const focusQuestion = useCallback(
    (question: ExamQuestionView) => {
      if (current.current?.questionId === question.questionId) return;
      recordTime();
      current.current = question;
      setVisited((all) => (all[question.questionId] ? all : {...all, [question.questionId]: true}));
    },
    [recordTime],
  );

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
    recordTime();
    await flush();
    const ok = await submit();
    inFlight.current = false;
    if (ok) {
      leave();
      return;
    }
    failures.current += 1;
    setSubmitState('failed');
  }, [recordTime, flush, submit, leave]);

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

  // The band's "Current Time": the server's clock, ticking. Set after mount,
  // so the server's render and the browser's agree.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const offset = Date.parse(clock.serverNow) - Date.now();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [clock.serverNow]);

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

  useEffect(() => {
    if (!tabSubmitted) return;
    const id = window.setTimeout(() => setTabSubmitted(null), 5_000);
    return () => window.clearTimeout(id);
  }, [tabSubmitted]);

  // --- Answering and moving ---------------------------------------------------
  const setAnswer = (question: ExamQuestionView, next: ExamAnswer) => {
    const key = question.questionId;
    setAnswers((all) => ({...all, [key]: next}));
    setVisited((all) => ({...all, [key]: true}));
    for (const entry of toSavedAnswers(question, next)) {
      save({questionId: entry.questionId, answer: entry.answer, visited: true});
    }
  };

  // The question list of the tab, and the row a status square asked for.
  const list = useRef<HTMLDivElement>(null);
  const [goTo, setGoTo] = useState<string | null>(null);

  const openTab = (index: number, questionId: string | null = null) => {
    if (index !== tabIndex) {
      recordTime();
      current.current = null;
      setTabIndex(index);
    }
    setGoTo(questionId);
    if (questionId === null && list.current) list.current.scrollTop = 0;
  };

  // Once the tab is on the screen: bring the asked-for question into view and
  // put the caret in its answer, as the board's squares do.
  useEffect(() => {
    if (goTo === null) return;
    const row = list.current?.querySelector<HTMLElement>(`[data-question="${goTo}"]`);
    if (row) {
      row.scrollIntoView({block: 'center'});
      const field =
        row.querySelector<HTMLElement>('input, textarea') ??
        row.nextElementSibling?.querySelector<HTMLElement>('input, textarea');
      field?.focus({preventScroll: true});
    }
    setGoTo(null);
  }, [goTo, tabIndex]);

  // The board's per-tab Submit: whatever is still on its way goes now, then
  // on to the next tab. The answers were already being saved as written.
  const submitTab = () => {
    recordTime();
    void flush();
    setTabSubmitted({id: Date.now(), code: tab.code});
    announce(tb('submitted', {tab: tab.code}), 'polite');
    if (tabIndex < tabs.length - 1) openTab(tabIndex + 1);
  };

  // --- What the screen shows ---------------------------------------------------
  const shortAttempt = paper.rules.shortAttempt;
  const whole = useMemo(
    () => tallyPaper(paper.sections, answers, {}, visited, shortAttempt),
    [paper.sections, answers, visited, shortAttempt],
  );
  const bytes = useMemo(() => answerBytes(answers), [answers]);
  const worth = marksLine(tab, shortAttempt);
  const shortTab = tab.code === 'Q7' ? whole.sections.find((entry) => entry.code === 'Q7') : null;

  const low = countdown !== null && countdown <= EXAM_LAYOUT.clockWarningSeconds;
  const blocked = outOfFullscreen || paused || submitting;
  const at = (value: Date | number) => format.dateTime(value, {hour: 'numeric', minute: '2-digit'});
  const titleKey = BOARD_TAB_TITLE_KEYS[tab.code] ?? 'fib';

  // Q7: a sixth answer is not a sixth mark (spec §9.2), and the student is
  // told so before they spend the time writing it.
  const shortCountNote =
    shortTab && shortTab.required < tab.rows.length && shortTab.answered > shortTab.required
      ? paper.rules.q7Counted === 'BEST'
        ? t('shortExtraBest', {count: shortTab.required, answered: shortTab.answered})
        : t('shortExtraFirst', {count: shortTab.required, answered: shortTab.answered})
      : null;

  return (
    <div className={styles.frame} style={boardVars()}>
      <BoardHeader
        isDemo={paper.board.isDemo}
        end={
          <>
            <span className={styles.clockLabel}>{tb('currentTime')}</span>
            <span className={styles.clockValue}>
              {now === null
                ? null
                : format.dateTime(now, {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    timeZone: 'Asia/Kolkata',
                  })}
            </span>
            <span className={styles.clockLabel}>{tb('timeLeft')}</span>
            <span
              className={`${styles.clockValue} ${low ? styles.clockValueLow : ''}`}
              role="timer"
              aria-label={tb('timeLeft')}
            >
              {countdown === null ? '—' : formatClock(countdown)}
            </span>
            <span className={styles.clockLabel}>{tb('hc')}</span>
            <span className={`${styles.clockValue} ${styles.hcValue}`}>00</span>
          </>
        }
      />

      <div className={styles.details}>
        <span className={styles.detailLabel}>{tb('seatNo')}</span>
        <span className={styles.detailChip}>{paper.board.seatNo}</span>
        <span className={styles.detailValue}>{paper.student.name}</span>
        <span className={styles.detailLabel}>{tb('subjectCode')}</span>
        <span className={styles.detailValue}>{paper.board.subjectCode}</span>

        <span className={styles.detailLabel}>{tb('indexNo')}</span>
        <span className={styles.detailChip}>{paper.board.indexNo}</span>
        <span className={styles.detailValue} data-testid="save-status">
          {state === 'saving' ? t('saving') : connectionLost ? t('notSavedYet') : null}
        </span>
        <span className={styles.detailLabel}>{tb('batch')}</span>
        <span className={styles.detailValue}>{paper.board.batch}</span>

        <span />
        <span />
        <span />
        <span className={styles.detailLabel}>{tb('paperId')}</span>
        <span className={styles.detailValue}>{paper.board.paperId}</span>
      </div>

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

      {tabSubmitted ? (
        <Banner
          key={tabSubmitted.id}
          container="section"
          status="success"
          collapsible={false}
          title={tb('submitted', {tab: tabSubmitted.code})}
        />
      ) : null}

      {/* Everything the student writes in. Inert, not just blurred, while
          they may not write: a blur alone still took keystrokes. */}
      <div
        className={`${styles.work} ${outOfFullscreen || paused ? styles.blurred : ''}`}
        inert={blocked || undefined}
      >
        <StatusPanel
          tabs={tabs}
          tabIndex={tabIndex}
          answers={answers}
          saving={state === 'saving'}
          isDisabled={submitting}
          onOpen={openTab}
          onFinish={() => setConfirming(true)}
        />

        <main className={styles.paper}>
          <div className={styles.paperHead}>
            <h1 className={styles.paperTitle}>
              {tb('questionNo', {
                number: tab.code.slice(1),
                title: tb(`title.${titleKey}`),
              })}
            </h1>
            <div className={styles.paperMeta}>
              <span className={styles.fileSize}>
                {tb('ansFileSize')} {tb('bytes', {count: bytes})}
              </span>
              {worth ? <span className={styles.marksLine}>{tb('marksLine', worth)}</span> : null}
              {shortTab && shortTab.required < tab.rows.length ? (
                <span className={styles.anyOf}>
                  {tb('anyOf', {count: shortTab.required, shown: tab.rows.length})}
                </span>
              ) : null}
            </div>
          </div>

          <div className={styles.tabs} role="tablist" aria-label={t('sectionsLabel')}>
            {tabs.map((entry, index) => {
              const on = index === tabIndex;
              return (
                <button
                  key={entry.code}
                  id={tabId(entry.code)}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-controls={PANEL_ID}
                  className={`${styles.tab} ${on ? styles.tabOn : ''}`}
                  onClick={() => openTab(index)}
                >
                  {entry.code}
                </button>
              );
            })}
          </div>

          <div
            className={styles.list}
            id={PANEL_ID}
            role="tabpanel"
            aria-labelledby={tabId(tab.code)}
            ref={list}
          >
            {shortCountNote ? (
              <Banner status="warning" collapsible={false} title={shortCountNote} />
            ) : null}
            <BoardQuestions
              key={tab.code}
              tab={tab}
              answers={answers}
              onAnswer={setAnswer}
              onFocusQuestion={focusQuestion}
              onSubmit={submitTab}
              isDisabled={submitting}
            />
          </div>
        </main>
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

/**
 * The board's left panel: a button per question tab and a square per answer
 * in it — red until answered, green once it is — then Finish Exam.
 */
function StatusPanel({
  tabs,
  tabIndex,
  answers,
  saving,
  isDisabled,
  onOpen,
  onFinish,
}: {
  tabs: BoardTab[];
  tabIndex: number;
  answers: Record<string, ExamAnswer>;
  saving: boolean;
  isDisabled: boolean;
  onOpen: (index: number, questionId?: string | null) => void;
  onFinish: () => void;
}) {
  const t = useTranslations('exam');
  const tb = useTranslations('exam.board');
  return (
    <nav className={styles.status} aria-label={tb('status')}>
      <div className={styles.statusTitle}>{tb('status')}</div>
      {tabs.map((entry, index) => (
        <div key={entry.code} className={styles.statusRow}>
          <button
            type="button"
            className={`${styles.sectionButton} ${index === tabIndex ? styles.sectionButtonOn : ''}`}
            aria-current={index === tabIndex ? 'true' : undefined}
            onClick={() => onOpen(index)}
          >
            {entry.code}
          </button>
          <div
            className={styles.squares}
            role="group"
            aria-label={tb('statusOf', {tab: entry.code})}
          >
            {entry.rows.map((row) => {
              const done = isAnswered(answers[row.question.questionId] ?? {kind: 'none'});
              return (
                <button
                  key={row.question.questionId}
                  type="button"
                  className={styles.square}
                  style={{background: rowColour(answers[row.question.questionId])}}
                  aria-label={tb('squareLabel', {
                    tab: entry.code,
                    row: row.label,
                    state: done ? tb('stateDone') : tb('stateOpen'),
                  })}
                  data-state={done ? 'done' : 'open'}
                  onClick={() => onOpen(index, row.question.questionId)}
                />
              );
            })}
          </div>
        </div>
      ))}
      <div className={styles.statusFoot}>
        {saving ? <Spinner size="sm" aria-label={t('saving')} /> : null}
        <button type="button" className={styles.action} onClick={onFinish} disabled={isDisabled}>
          {tb('finishExam')}
        </button>
      </div>
    </nav>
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

function initialVisited(paper: ExamPaperView): Record<string, boolean> {
  return Object.fromEntries(
    paper.sections.flatMap((section) =>
      section.questions.map((question) => [question.questionId, question.visited]),
    ),
  );
}

export {isFullscreen};
