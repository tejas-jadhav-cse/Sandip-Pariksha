import {
  AttemptStatus,
  IntegrityType,
  LiveState,
  type PaperKind,
  PubStatus,
  SubmitReason,
} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import {shortAttemptFor} from '../checking/service';
import {SECTION_CODES, type SectionCode} from '../engine/blueprint';
import {countedMarks} from '../engine/paper';
import {
  type ViewQuestion,
  buildPaperView,
  choiceOptions,
  matchRightColumn,
  optionOrder,
  toDisplayIndex,
  toDisplayIndexes,
} from '../engine/view';
import {publishIntegrity} from '../live/bus';
import {liveRules} from '../live/service';
import {prisma} from '../prisma';
import {responsesOf} from './packed';
import {studentContext} from './context';
import {seriesWindowFor} from './open';
import {liveDuration} from '../live/service';
import {scheduleAutoSubmit} from './queue';
import type {QuestionTypeCode} from '../questions/definition';
import {
  type DisplayAnswer,
  type ExamPaperSettings,
  attemptSettings,
  finishAttempt,
  loadAttemptFor,
  toCanonicalAnswer,
  toStoredQuestion,
} from './service';

/**
 * The board-style exam screen's side of the server (spec §10, §11).
 *
 * Everything here is written against one rule: the browser is not trusted and
 * is not authoritative. The clock is the server's, the deadline is the
 * server's, the answer is normalised and stored by the server, and the paper
 * is auto-submitted by a job whether or not a browser is still open. A tab
 * that is closed, refreshed, disconnected or tampered with changes nothing
 * about what the student's paper is worth.
 *
 * The one thing the browser owns is what it shows, and even that is derived
 * from `Attempt.shuffleSeed` rather than stored, so it is the same on every
 * reload (spec §8.2).
 */

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------

/**
 * Slack on the deadline before anything is submitted behind a student's back.
 *
 * Thirty seconds covers a save that was in flight when the clock ran out and
 * a little clock skew between the web process and the database. It is not
 * extra exam time: the student's own countdown hit zero and their screen has
 * already stopped them.
 */
export const EXPIRY_GRACE_MS = 30_000;

/**
 * Ends a paper whose deadline has passed, before answering the request that
 * noticed (spec §10.2).
 *
 * The BullMQ job is the designed route and the sweep is its safety net, but
 * both live in the worker — and a college that forgets to start the worker
 * would otherwise have papers that never close at all. This path needs
 * nothing running but the web process: the next time anybody touches the
 * attempt, it is submitted first and the request is answered against a closed
 * paper (DECISIONS.md D-55).
 *
 * Returns true when it submitted something.
 */
export async function expireIfDue(user: {id: string}, attemptId: string): Promise<boolean> {
  const attempt = await prisma.attempt.findFirst({
    where: {id: attemptId, userId: user.id},
    select: {status: true, deadlineAt: true, liveExamId: true},
  });

  if (!attempt || attempt.status !== AttemptStatus.IN_PROGRESS || !attempt.deadlineAt) {
    return false;
  }
  if (attempt.deadlineAt.getTime() + EXPIRY_GRACE_MS > Date.now()) return false;
  // A paused live exam's clock is stopped: resuming moves every deadline on
  // by the length of the pause (spec §15), so a deadline that passed while
  // the hall was waiting is not a deadline yet.
  if (await isPausedLive(attempt.liveExamId)) return false;

  // `finishAttempt` refuses an attempt that is not in progress, so the job,
  // the sweep and this racing each other costs one submission, not three.
  const result = await finishAttempt(user, attemptId, SubmitReason.TIMER);
  return result !== null;
}

/** Is this attempt's live exam paused by its teacher right now? */
export async function isPausedLive(liveExamId: string | null): Promise<boolean> {
  if (!liveExamId) return false;
  const exam = await prisma.liveExam.findUnique({
    where: {id: liveExamId},
    select: {state: true},
  });
  return exam?.state === LiveState.PAUSED;
}

// ---------------------------------------------------------------------------
// Starting the clock (UI review, 19 Dec 2026)
// ---------------------------------------------------------------------------

/**
 * A paper the student started themselves whose clock has not started yet.
 *
 * A full, custom, model, previous-year or series paper is created when the
 * student presses Start on Tests, but its clock starts only when they press
 * Start on the instructions page: time spent reading the rules, or on a phone
 * being told to find a desktop, is not exam time. A live exam's clock is the
 * teacher's (spec §15) and an untimed paper has none, so neither waits.
 */
export function awaitingStart(
  attempt: {liveExamId: string | null; deadlineAt: Date | null},
  paper: {durationMin: number | null},
): boolean {
  return attempt.liveExamId === null && attempt.deadlineAt === null && (paper.durationMin ?? 0) > 0;
}

export type BeginOutcome =
  | {ok: true; deadlineAt: string | null}
  | {ok: false; reason: 'gone' | 'closed' | 'window'};

/**
 * Starts the clock: Start on the instructions page (spec §10.1).
 *
 * Idempotent. A second press, a second tab or a retried request keeps the
 * first deadline — the update only lands on a row that still has none — so
 * pressing Start again can never buy time. The auto-submit job is scheduled
 * here, not when the attempt was made: a paper nobody began never ends
 * itself, never scores and never counts (analytics read SUBMITTED only).
 *
 * A test-series paper is sat inside its window (D-112), and that is checked
 * again here: the window has to be open when the clock starts, not only when
 * the paper was opened.
 */
export async function beginAttempt(
  user: {id: string},
  attemptId: string,
  now: Date = new Date(),
): Promise<BeginOutcome> {
  const attempt = await prisma.attempt.findFirst({
    where: {id: attemptId, userId: user.id},
    select: {
      id: true,
      status: true,
      deadlineAt: true,
      liveExamId: true,
      paper: {select: {id: true, durationMin: true, streamId: true}},
    },
  });
  if (!attempt) return {ok: false, reason: 'gone'};
  if (attempt.status !== AttemptStatus.IN_PROGRESS) return {ok: false, reason: 'closed'};

  if (!awaitingStart(attempt, attempt.paper)) {
    return {ok: true, deadlineAt: attempt.deadlineAt?.toISOString() ?? null};
  }

  const window = await seriesWindowFor(
    {userId: user.id, streamId: attempt.paper.streamId},
    attempt.paper.id,
  );
  if (window && (now < window.opensAt || now > window.closesAt)) {
    return {ok: false, reason: 'window'};
  }

  const deadlineAt = new Date(now.getTime() + (attempt.paper.durationMin ?? 0) * 60_000);
  const {count} = await prisma.attempt.updateMany({
    where: {id: attempt.id, status: AttemptStatus.IN_PROGRESS, deadlineAt: null},
    data: {startedAt: now, deadlineAt},
  });

  if (count === 0) {
    // Another request began it first: theirs is the deadline.
    const first = await prisma.attempt.findUnique({
      where: {id: attempt.id},
      select: {status: true, deadlineAt: true},
    });
    if (!first || first.status !== AttemptStatus.IN_PROGRESS) return {ok: false, reason: 'closed'};
    return {ok: true, deadlineAt: first.deadlineAt?.toISOString() ?? null};
  }

  // The server ends the paper, not the browser (spec §10.2).
  await scheduleAutoSubmit(attempt.id, user.id, deadlineAt);
  return {ok: true, deadlineAt: deadlineAt.toISOString()};
}

// ---------------------------------------------------------------------------
// The paper, as the exam screen draws it
// ---------------------------------------------------------------------------

/** Section headings, from the board's own paper (spec §2.1). */
export const SECTION_NAMES: Record<SectionCode, string> = {
  Q1: 'Fill in the blanks',
  Q2: 'State true or false',
  Q3: 'Multiple choice, one correct answer',
  Q4: 'Multiple choice, two correct answers',
  Q5: 'Multiple choice, three correct answers',
  Q6: 'Match the following',
  Q7: 'Answer briefly (attempt any 5 of 8)',
  Q8A: 'Write code — one of two options',
  Q8B: 'Write code — one of two options',
};

/** How many options a section allows a student to tick. */
export function selectionLimit(type: QuestionTypeCode): number | null {
  if (type === 'MCQ2') return 2;
  if (type === 'MCQ3') return 3;
  return null;
}

/**
 * One screen control's state.
 *
 * Not the same shape as `DisplayAnswer`, which is one bank question's answer:
 * Q6 is four bank questions behind a single control (D-16), so the control
 * holds a pick per pair and the save sends four answers.
 */
export type ExamAnswer =
  | {kind: 'text'; value: string}
  | {kind: 'bool'; value: boolean}
  | {kind: 'choice'; indexes: number[]}
  | {kind: 'match'; picks: Record<string, number | null>}
  | {kind: 'none'};

export interface ExamQuestion extends ViewQuestion {
  /** The saved answer, back in the space the screen is drawing in. */
  answer: ExamAnswer;
  markedReview: boolean;
  visited: boolean;
  timeSpentS: number;
}

export interface ExamSection {
  code: SectionCode;
  name: string;
  questions: ExamQuestion[];
}

export interface ExamView {
  attemptId: string;
  paperId: string;
  kind: PaperKind;
  title: string;
  totalMarks: number;
  status: AttemptStatus;
  /** Null for an untimed paper, or one whose clock has not started. */
  deadlineAt: string | null;
  /** The server's clock, so the browser can work out its own offset. */
  serverNow: string;
  startedAt: string;
  durationMin: number | null;
  /**
   * False while a self-started timed paper waits on its instructions page:
   * its questions are not sent until the student presses Start, because the
   * clock starts then (`beginAttempt`).
   */
  begun: boolean;
  student: {name: string; prn: string; className: string};
  /** "12th Science": the class and course the paper is for, for the top bar. */
  course: string;
  sections: ExamSection[];
  settings: ExamPaperSettings;
  /** Warnings already counted against this attempt (spec §11). */
  warnings: number;
  /** Set when this paper is being sat in a live exam (spec §15). */
  liveExamId: string | null;
}

/**
 * Builds the whole paper for the exam screen.
 *
 * Nothing here can answer a question: `buildPaperView` carries no key, and the
 * saved answer is the student's own (spec §8.3). The exam screen holds the
 * entire paper in memory on purpose — a student jumping from Q1.3 to Q7.6
 * should not wait for a request, and an exam hall's network is the one thing
 * least worth depending on.
 */
export async function examView(user: CurrentUser, attemptId: string): Promise<ExamView | null> {
  // A paper whose clock ran out is closed before it is drawn (D-55).
  await expireIfDue(user, attemptId);

  const loaded = await loadAttemptFor(user, attemptId);
  if (!loaded) return null;

  const {attempt, paper, items, questions} = loaded;

  // A live exam is monitored, whatever the paper's own settings say. The
  // paper may have been picked rather than uploaded, and a hall with an
  // invigilator in it is the one place integrity is not optional (spec §11).
  const settings = await attemptSettings(attempt, paper);

  const [responses, warnings, liveRules] = await Promise.all([
    responsesOf(attempt),
    prisma.integrityEvent.count({where: {attemptId: attempt.id, countsAsWarning: true}}),
    // A live exam runs for its own duration (D-143), not the paper's.
    attempt.liveExamId
      ? prisma.liveExam
          .findUnique({where: {id: attempt.liveExamId}, select: {rules: true}})
          .then((row) => row?.rules ?? null)
      : Promise.resolve(null),
  ]);

  const saved = new Map(responses.map((response) => [response.questionId, response]));
  const viewable = questions.map(toStoredQuestion);
  const view = buildPaperView(attempt.shuffleSeed, items, viewable);
  const rightColumn = matchRightColumn(attempt.shuffleSeed, items, viewable);
  const byId = new Map(questions.map((question) => [question.id, question]));

  const sections: ExamSection[] = view.map((section) => ({
    code: section.code,
    name: SECTION_NAMES[section.code],
    questions: section.questions.map((question) => {
      const ids = question.pairs
        ? question.pairs.map((pair) => pair.questionId)
        : [question.questionId];
      const rows = ids.flatMap((id) => {
        const row = saved.get(id);
        return row ? [row] : [];
      });

      return {
        ...question,
        answer: toDisplayAnswer(question, ids, saved, byId, attempt.shuffleSeed, rightColumn),
        markedReview: rows.some((row) => row.markedReview),
        visited: rows.some((row) => row.visited),
        timeSpentS: rows.reduce((total, row) => total + row.timeSpentS, 0),
      };
    }),
  }));

  return {
    attemptId: attempt.id,
    paperId: paper.id,
    kind: paper.kind,
    title: paper.title,
    totalMarks: paper.totalMarks,
    status: attempt.status,
    deadlineAt: attempt.deadlineAt?.toISOString() ?? null,
    serverNow: new Date().toISOString(),
    startedAt: attempt.startedAt.toISOString(),
    durationMin: attempt.liveExamId ? liveDuration(liveRules, paper.durationMin) : paper.durationMin,
    begun: !awaitingStart(attempt, paper),
    student: {
      name: user.student?.fullName ?? user.name,
      prn: user.student?.prn ?? user.loginId,
      // "12th Science A": the class, the course and the division, which is
      // how a student would say where they sit.
      className: [user.student?.className, user.student?.streamName, user.student?.division]
        .filter(Boolean)
        .join(' '),
    },
    // The subject line itself is the page's to translate; the board's name
    // never appears — this is the college's screen (spec §10).
    course: [user.student?.className, user.student?.streamName].filter(Boolean).join(' '),
    sections,
    settings,
    warnings,
    liveExamId: attempt.liveExamId,
  };
}

/** A stored answer, rendered back into the space the screen is drawing in. */
function toDisplayAnswer(
  question: ViewQuestion,
  ids: readonly string[],
  saved: Map<string, {answer: unknown}>,
  byId: Map<string, {id: string; type: QuestionTypeCode; options: unknown}>,
  seed: number,
  rightColumn: readonly string[],
): ExamAnswer {
  if (question.pairs) {
    const picks: Record<string, number | null> = {};
    for (const id of ids) {
      const value = saved.get(id)?.answer;
      const at = typeof value === 'string' ? rightColumn.indexOf(value) : -1;
      picks[id] = at >= 0 ? at : null;
    }
    return {kind: 'match', picks};
  }

  const value = saved.get(question.questionId)?.answer;
  if (value === undefined || value === null) return {kind: 'none'};

  switch (question.type) {
    case 'FIB':
    case 'SHORT':
    case 'CODE':
      return typeof value === 'string' ? {kind: 'text', value} : {kind: 'none'};

    case 'TF':
      return typeof value === 'boolean' ? {kind: 'bool', value} : {kind: 'none'};

    case 'MCQ1': {
      if (typeof value !== 'number') return {kind: 'none'};
      const order = orderFor(byId.get(question.questionId), seed);
      const display = toDisplayIndex(order, value);
      return display === null ? {kind: 'none'} : {kind: 'choice', indexes: [display]};
    }

    case 'MCQ2':
    case 'MCQ3': {
      if (!Array.isArray(value)) return {kind: 'none'};
      const order = orderFor(byId.get(question.questionId), seed);
      const indexes = toDisplayIndexes(
        order,
        value.filter((entry) => Number.isInteger(entry)),
      );
      return indexes.length === 0 ? {kind: 'none'} : {kind: 'choice', indexes};
    }

    default:
      return {kind: 'none'};
  }
}

function orderFor(question: {id: string; options: unknown} | undefined, seed: number): number[] {
  if (!question) return [];
  const options = choiceOptions({
    id: question.id,
    type: 'MCQ1',
    body: '',
    marks: 0,
    codeLanguage: null,
    options: question.options as never,
  });
  return options ? optionOrder(seed, question.id, options.length) : [];
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

export interface ExamSaveInput {
  questionId: string;
  /** Absent leaves the stored answer alone — a visit or a flag on its own. */
  answer?: DisplayAnswer;
  markedReview?: boolean;
  visited?: boolean;
  /** Seconds to ADD to this question's running total (spec §10.2). */
  timeSpentS?: number;
}

export type SaveOutcome =
  | {ok: true; savedAt: string; deadlineAt: string | null}
  | {ok: false; reason: 'gone' | 'closed' | 'unknown-question' | 'not-begun'};

/**
 * Autosave (spec §10.2).
 *
 * Writes whatever the screen sends and says nothing about whether it was
 * right. It is deliberately idempotent and last-write-wins: the client
 * debounces, sends every ten seconds anyway, and flushes its IndexedDB buffer
 * on reconnect, so the same answer arrives more than once as a matter of
 * course.
 *
 * It refuses a submitted attempt. A buffer flushed after the deadline must not
 * reopen a paper the server has already closed and scored.
 */
export async function saveExamAnswers(
  user: CurrentUser,
  attemptId: string,
  inputs: readonly ExamSaveInput[],
): Promise<SaveOutcome> {
  // Before the write, not after: a save that arrives past the deadline must
  // find a closed paper and be refused, not land in an open one (D-55).
  await expireIfDue(user, attemptId);

  const loaded = await loadAttemptFor(user, attemptId);
  if (!loaded) return {ok: false, reason: 'gone'};

  const {attempt, paper, items, questions} = loaded;
  if (attempt.status !== AttemptStatus.IN_PROGRESS) return {ok: false, reason: 'closed'};
  // Answers belong to a paper whose clock is running. The screen never shows
  // a question before Start, so this only refuses a hand-made request.
  if (awaitingStart(attempt, paper)) return {ok: false, reason: 'not-begun'};

  const byId = new Map(questions.map((question) => [question.id, question]));
  if (inputs.some((input) => !byId.has(input.questionId))) {
    return {ok: false, reason: 'unknown-question'};
  }

  const rightColumn = matchRightColumn(attempt.shuffleSeed, items, questions.map(toStoredQuestion));

  for (const input of inputs) {
    const question = byId.get(input.questionId)!;
    const canonical =
      input.answer === undefined
        ? undefined
        : toCanonicalAnswer(input.answer, question, attempt.shuffleSeed, rightColumn);

    // No marking here. Q1–Q6 are scored on submit in one pass (spec §9.3), so
    // an answer changed six times costs six writes and one scoring.
    await prisma.response.upsert({
      where: {attemptId_questionId: {attemptId: attempt.id, questionId: question.id}},
      create: {
        attemptId: attempt.id,
        questionId: question.id,
        answer: (canonical ?? null) as never,
        markedReview: input.markedReview ?? false,
        visited: input.visited ?? true,
        timeSpentS: Math.max(0, Math.min(input.timeSpentS ?? 0, 86_400)),
      },
      update: {
        ...(canonical === undefined ? {} : {answer: canonical as never}),
        ...(input.markedReview === undefined ? {} : {markedReview: input.markedReview}),
        ...(input.visited === undefined ? {} : {visited: input.visited}),
        ...(input.timeSpentS
          ? {timeSpentS: {increment: Math.max(0, Math.min(input.timeSpentS, 86_400))}}
          : {}),
      },
    });
  }

  return {
    ok: true,
    savedAt: new Date().toISOString(),
    deadlineAt: attempt.deadlineAt?.toISOString() ?? null,
  };
}

// ---------------------------------------------------------------------------
// Integrity (spec §11)
// ---------------------------------------------------------------------------

/**
 * The events that count against the warning limit.
 *
 * Copying, the context menu and a blocked keystroke are recorded but do not
 * warn: they are things a student may do by habit, and a paper submitted for
 * a reflexive Ctrl-C would be an injustice the screen cannot explain. Leaving
 * the paper — full screen, the tab, the window — and opening dev tools are
 * the ones that mean something.
 */
export const WARNING_EVENTS: readonly IntegrityType[] = [
  IntegrityType.FULLSCREEN_EXIT,
  IntegrityType.TAB_SWITCH,
  IntegrityType.WINDOW_BLUR,
  IntegrityType.DEVTOOLS,
];

export interface IntegrityInput {
  type: IntegrityType;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

/**
 * Does this event count against the warning limit?
 *
 * The screen reports leaving full screen twice: once on the way out, and
 * once on the way back with how long it took (`meta.returned`). The second is
 * the duration of the first, not a second offence — counting it turned one
 * exit into two warnings, so a limit of three submitted the paper on the
 * second exit (UI review, 19 Dec 2026).
 */
export function isWarning(input: IntegrityInput, integrityOn: boolean): boolean {
  if (!integrityOn || !WARNING_EVENTS.includes(input.type)) return false;
  return input.meta?.returned !== true;
}

export interface IntegrityOutcome {
  ok: boolean;
  warnings: number;
  limit: number;
  /** True when this event tipped the attempt over and it was submitted. */
  autoSubmitted: boolean;
}

/**
 * Records one integrity event and, at the limit, ends the paper.
 *
 * The decision is the server's. A client that is lying about its warning count
 * — or has been edited not to send them at all — cannot talk itself out of a
 * submission, and one that has been killed cannot avoid the deadline job.
 */
export async function recordIntegrityEvent(
  // An id, like `finishAttempt`: the realtime server reports these for a
  // student it knows only from the session cookie (spec §15).
  user: {id: string},
  attemptId: string,
  input: IntegrityInput,
): Promise<IntegrityOutcome | null> {
  await expireIfDue(user, attemptId);

  const loaded = await loadAttemptFor(user, attemptId);
  if (!loaded) return null;

  const {attempt, paper} = loaded;
  const settings = await attemptSettings(attempt, paper);
  const countsAsWarning = isWarning(input, settings.integrity);

  await prisma.integrityEvent.create({
    data: {
      attemptId: attempt.id,
      type: input.type,
      durationMs: input.durationMs ?? null,
      meta: (input.meta ?? null) as never,
      countsAsWarning,
    },
  });

  const warnings = await prisma.integrityEvent.count({
    where: {attemptId: attempt.id, countsAsWarning: true},
  });

  const overLimit =
    settings.integrity && settings.autoSubmitOnLimit && warnings >= settings.warningLimit;

  // The teacher's live feed, wherever this was recorded (D-64). The row above
  // is the record; this is only how it reaches a screen, so it never decides
  // anything and never throws.
  if (attempt.liveExamId) {
    const student = await prisma.studentProfile.findUnique({
      where: {userId: user.id},
      select: {prn: true, fullName: true},
    });

    await publishIntegrity({
      liveExamId: attempt.liveExamId,
      userId: user.id,
      name: student?.fullName ?? '',
      prn: student?.prn ?? '',
      type: input.type,
      at: new Date().toISOString(),
      countsAsWarning,
      warnings,
    });
  }

  if (overLimit && attempt.status === AttemptStatus.IN_PROGRESS) {
    await finishAttempt(user, attemptId, SubmitReason.WARNING_LIMIT);
    return {ok: true, warnings, limit: settings.warningLimit, autoSubmitted: true};
  }

  return {ok: true, warnings, limit: settings.warningLimit, autoSubmitted: false};
}

// ---------------------------------------------------------------------------
// The result (spec §12.2 `/s/result/[attemptId]`)
// ---------------------------------------------------------------------------

export interface SectionResult {
  code: SectionCode;
  name: string;
  attempted: number;
  shown: number;
  /** Null while a teacher still has to mark it (spec §9.3). */
  marks: number | null;
  possible: number;
}

export interface ChapterResult {
  code: string;
  name: string;
  marks: number;
  possible: number;
}

export interface IntegrityLine {
  type: IntegrityType;
  at: string;
  durationMs: number | null;
}

export interface ExamResultView {
  attemptId: string;
  title: string;
  stream: string;
  submittedAt: string | null;
  autoMarks: number;
  autoPossible: number;
  manualPossible: number;
  scoreTotal: number | null;
  manualPending: boolean;
  totalMarks: number;
  minutesUsed: number;
  durationMin: number | null;
  warnings: number;
  events: IntegrityLine[];
  sections: SectionResult[];
  chapters: ChapterResult[];
  reviewReleased: boolean;
  /**
   * Why the answers are not out yet: a live exam's are released once it has
   * ended for everyone (`afterExam`), or only when the teacher chooses
   * (`teacher`). Null when they are out.
   */
  reviewHeld: 'afterExam' | 'teacher' | null;
  /** Sat in a live exam: its back button goes to Live exam, not Tests (D-127). */
  isLive: boolean;
  /** Q7/Q8 marks once a teacher has given them all. */
  manualMarks: number | null;
  /**
   * How the paper ended when the student did not press Submit: the clock,
   * the warning limit, or the teacher (ending the exam, submitting this
   * paper, or removing the student from the hall).
   */
  ending: 'TIMER' | 'WARNING_LIMIT' | 'FACULTY_END' | 'FACULTY_FORCE' | 'REMOVED' | null;
  /** The chapter Q1–Q6 went worst in, to practise next. */
  weakestChapter: {code: string; name: string} | null;
}

export async function examResult(
  user: CurrentUser,
  attemptId: string,
): Promise<ExamResultView | null> {
  // A student who closed the laptop and came back to the result page is how
  // this is usually noticed: the paper is scored on the way in (D-55).
  await expireIfDue(user, attemptId);

  const loaded = await loadAttemptFor(user, attemptId);
  if (!loaded) return null;

  const {attempt, paper, items, questions} = loaded;
  if (attempt.status !== AttemptStatus.SUBMITTED) return null;

  const [responses, events, chapters, context] = await Promise.all([
    responsesOf(attempt),
    prisma.integrityEvent.findMany({
      where: {attemptId: attempt.id},
      orderBy: {at: 'asc'},
      select: {type: true, at: true, durationMs: true, countsAsWarning: true},
    }),
    chapterOf(questions.map((question) => question.id)),
    studentContext(user),
  ]);

  /**
   * What a section is WORTH, which is not what it prints.
   *
   * Q7 shows eight questions and counts five; Q8 offers two options in each
   * part and counts one (spec §2.1). Summing the printed questions makes the
   * manual half of a Science paper 36 marks instead of 20, and then the
   * auto-checked half reads "out of 44" instead of "out of 60".
   */
  const shortAttempt = await shortAttemptFor(paper.id);
  const worth = (code: SectionCode, printed: number): number | null => {
    const section = context?.blueprint.sections.find((entry) => entry.code === code);
    return section ? countedMarks(section, printed, shortAttempt) : null;
  };

  const saved = new Map(responses.map((response) => [response.questionId, response]));
  const byId = new Map(questions.map((question) => [question.id, question]));

  const sections: SectionResult[] = [];
  for (const code of SECTION_CODES) {
    const inSection = items.filter((item) => item.section === code);
    if (inSection.length === 0) continue;

    let attempted = 0;
    let marks = 0;
    let possible = 0;
    let manual = false;

    for (const item of inSection) {
      const question = byId.get(item.questionId);
      if (!question) continue;
      const row = saved.get(item.questionId);
      if (row && row.answer !== null) attempted += 1;
      possible += question.marks;
      if (question.type === 'SHORT' || question.type === 'CODE') manual = true;
      marks += row?.marksAwarded ?? 0;
    }

    // Q6's four pairs are one question on the paper (D-16).
    const shown = code === 'Q6' ? 1 : inSection.length;
    sections.push({
      code,
      name: SECTION_NAMES[code],
      attempted: code === 'Q6' ? (attempted > 0 ? 1 : 0) : attempted,
      shown,
      marks: manual && attempt.manualPending ? null : marks,
      possible: manual ? (worth(code, inSection.length) ?? possible) : possible,
    });
  }

  const byChapter = new Map<string, ChapterResult>();
  for (const question of questions) {
    if (question.type === 'SHORT' || question.type === 'CODE') continue;
    const chapter = chapters.get(question.id);
    if (!chapter) continue;

    const row = saved.get(question.id);
    const entry = byChapter.get(chapter.code) ?? {
      code: chapter.code,
      name: chapter.name,
      marks: 0,
      possible: 0,
    };
    entry.marks += row?.marksAwarded ?? 0;
    entry.possible += question.marks;
    byChapter.set(chapter.code, entry);
  }

  // The auto-checked half is simply what Q1–Q6 add up to: those sections
  // print exactly what they count. The rest of the paper's total is the
  // teacher's, whatever the OR options print.
  const autoPossible = sections
    .filter((section) => !section.code.startsWith('Q7') && !section.code.startsWith('Q8'))
    .reduce((total, section) => total + section.possible, 0);
  const manualPossible = Math.max(0, paper.totalMarks - autoPossible);

  const finishedAt = attempt.submittedAt ?? new Date();
  const settings = await attemptSettings(attempt, paper);
  const live = attempt.liveExamId
    ? await prisma.liveExam.findUnique({
        where: {id: attempt.liveExamId},
        select: {rules: true, state: true},
      })
    : null;
  const removed = attempt.liveExamId
    ? (await prisma.liveParticipant.findUnique({
        where: {liveExamId_userId: {liveExamId: attempt.liveExamId, userId: user.id}},
        select: {status: true},
      }))?.status === 'REMOVED'
    : false;
  const chapterList = [...byChapter.values()].sort((a, b) => a.code.localeCompare(b.code));

  return {
    attemptId: attempt.id,
    title: paper.title,
    stream: user.student?.streamName ?? '',
    submittedAt: attempt.submittedAt?.toISOString() ?? null,
    autoMarks: attempt.scoreAuto ?? 0,
    autoPossible,
    manualPossible,
    scoreTotal: attempt.scoreTotal,
    manualPending: attempt.manualPending,
    totalMarks: paper.totalMarks,
    minutesUsed: Math.max(
      0,
      Math.round((finishedAt.getTime() - attempt.startedAt.getTime()) / 60_000),
    ),
    durationMin: live ? liveDuration(live.rules, paper.durationMin) : paper.durationMin,
    warnings: events.filter((event) => event.countsAsWarning).length,
    events: events.map((event) => ({
      type: event.type,
      at: event.at.toISOString(),
      durationMs: event.durationMs,
    })),
    sections,
    chapters: chapterList,
    reviewReleased: settings.showAnswersAfter,
    reviewHeld: settings.showAnswersAfter
      ? null
      : live && liveRules(live.rules).releaseAnswers
        ? 'afterExam'
        : 'teacher',
    isLive: attempt.liveExamId !== null,
    manualMarks: attempt.manualPending
      ? null
      : (attempt.scoreManual ??
        (attempt.scoreTotal === null ? null : attempt.scoreTotal - (attempt.scoreAuto ?? 0))),
    ending: removed
      ? 'REMOVED'
      : attempt.submitReason && attempt.submitReason !== SubmitReason.USER
        ? attempt.submitReason
        : null,
    weakestChapter: weakestOf(chapterList),
  };
}

/**
 * The chapter with the lowest share of its Q1–Q6 marks, ties to the one worth
 * more. Null when every chapter was full marks or there was nothing to mark.
 */
export function weakestOf(
  chapters: readonly ChapterResult[],
): {code: string; name: string} | null {
  let worst: ChapterResult | null = null;
  for (const chapter of chapters) {
    if (chapter.possible <= 0 || chapter.marks >= chapter.possible) continue;
    const share = chapter.marks / chapter.possible;
    const worstShare = worst ? worst.marks / worst.possible : Infinity;
    if (share < worstShare || (share === worstShare && chapter.possible > (worst?.possible ?? 0))) {
      worst = chapter;
    }
  }
  return worst ? {code: worst.code, name: worst.name} : null;
}

async function chapterOf(
  questionIds: readonly string[],
): Promise<Map<string, {code: string; name: string}>> {
  if (questionIds.length === 0) return new Map();

  const rows = await prisma.question.findMany({
    where: {id: {in: [...questionIds]}, status: {not: PubStatus.ARCHIVED}},
    select: {
      id: true,
      concept: {select: {topic: {select: {chapter: {select: {code: true, name: true}}}}}},
    },
  });

  return new Map(
    rows.map((row) => [
      row.id,
      {code: row.concept.topic.chapter.code, name: row.concept.topic.chapter.name},
    ]),
  );
}
