import {AttemptStatus, LiveState, PaperKind, PubStatus, SubmitReason} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import type {SectionCode} from '../engine/blueprint';
import type {DifficultyMix} from '../engine/difficulty';
import {type ShortCell, generateCustomMock, generateFullMock} from '../engine/paper';
import {mulberry32, newShuffleSeed} from '../engine/random';
import {
  type ManualResponse,
  type Score,
  type ScoringRules,
  isAutoChecked,
  manualTotal,
  scoreAuto,
} from '../engine/score';
import {shortAttemptFor} from '../checking/service';
import {
  type AnswerInput,
  type CorrectAnswerView,
  type DisplayAnswer,
  correctAnswerView,
  scorable,
  toCanonicalAnswer,
} from '../engine/check';
import {
  type PaperItemRef,
  type ViewQuestion,
  type ViewableQuestion,
  buildPaperView,
} from '../engine/view';

// The exam screen's save path maps answers through the same function the
// browser's practice checker uses (v2 §4).
export {toCanonicalAnswer};
export type {AnswerInput, CorrectAnswerView, DisplayAnswer};
import {liveRules} from '../live/service';
import {prisma} from '../prisma';
import type {QuestionTypeCode} from '../questions/definition';
import {scoringRules} from '../scoring';
import {type StudentContext, loadBank, studentContext} from './context';
import {cancelAutoSubmit} from './queue';
import {
  type CustomSelection,
  type OpenAttempt,
  openAttemptsOf,
  sameSelection,
  seriesWindowFor,
} from './open';
import {packIfDone, responsesOf} from './packed';
import {itemsOfPaper, packItems} from './paper-items';

/**
 * Starting, taking and finishing a practice paper (spec §8, §9, §12.2).
 *
 * The rule that shapes this file: a timed paper's browser is never told
 * anything it has not earned. `practiceView` sends the questions with no key
 * attached until the paper is submitted and released. (Untimed practice is
 * different by the owner's decision, v2 §4: see `lib/practice`.)
 *
 * Everything the student posts is in display space — "I picked the second
 * option" — and is mapped back through the attempt's seed before it is stored,
 * so what lands in `Response.answer` means the same thing whatever order the
 * screen happened to show.
 */

// ---------------------------------------------------------------------------
// Kinds and settings
// ---------------------------------------------------------------------------

/** Practice kinds answer one question at a time and show the answer at once. */
export const INSTANT_FEEDBACK_KINDS: readonly PaperKind[] = [
  PaperKind.QUICK,
  PaperKind.CONCEPT,
  PaperKind.CHAPTER,
  PaperKind.PRACTICE,
];

/** Kinds that open in the board-style exam screen (spec §1, §10). */
export const EXAM_SCREEN_KINDS: readonly PaperKind[] = [
  PaperKind.FULL_MOCK,
  PaperKind.CUSTOM,
  PaperKind.MODEL,
  PaperKind.PYQ,
  PaperKind.SERIES,
  PaperKind.LIVE,
];

export interface PaperSettings {
  instantFeedback: boolean;
  examScreen: boolean;
  allowRetake: boolean;
}

export function paperSettings(value: unknown): PaperSettings {
  const raw = (value ?? {}) as Partial<PaperSettings>;
  return {
    instantFeedback: raw.instantFeedback === true,
    examScreen: raw.examScreen === true,
    allowRetake: raw.allowRetake !== false,
  };
}

/**
 * What the exam screen needs to know about a paper (spec §10, §11).
 *
 * Integrity is OFF by default, and that is deliberate for a practice mock. A
 * student practising alone at home should not have their paper submitted
 * because they alt-tabbed to a calculator; a live exam in a lab is a different
 * situation with an invigilator in the room, and M9 turns it on there.
 */
export interface ExamPaperSettings extends PaperSettings {
  integrity: boolean;
  warningLimit: number;
  autoSubmitOnLimit: boolean;
  /** Whether a student may read the answers afterwards (spec §12.2). */
  showAnswersAfter: boolean;
}

export const DEFAULT_WARNING_LIMIT = 3;

export function examSettings(value: unknown): ExamPaperSettings {
  const raw = (value ?? {}) as Partial<ExamPaperSettings>;
  const limit = Number(raw.warningLimit);

  return {
    ...paperSettings(value),
    integrity: raw.integrity === true,
    warningLimit: Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_WARNING_LIMIT,
    autoSubmitOnLimit: raw.autoSubmitOnLimit !== false,
    // A generated practice mock releases its answers; a faculty-built paper
    // waits for the teacher to release them (spec §12.3, M9).
    showAnswersAfter: raw.showAnswersAfter !== false,
  };
}

/**
 * The settings an attempt is actually held to.
 *
 * For a live exam the exam's own rules win over the paper's (OWASP review,
 * 17 Dec 2026, D-132): the paper may be a model or PYQ paper picked from the
 * bank, whose settings say "no integrity, answers on submit" because it is
 * also sat at home. In the hall:
 *   - integrity is always on, with the teacher's warning limit and
 *     auto-submit choice from `LiveExam.rules`;
 *   - answers are shown only once the whole exam has ENDED and the teacher
 *     chose to release them — never while classmates are still writing.
 */
export async function attemptSettings(
  attempt: {liveExamId: string | null},
  paper: {settings: unknown},
): Promise<ExamPaperSettings> {
  const base = examSettings(paper.settings);
  if (!attempt.liveExamId) return base;

  const exam = await prisma.liveExam.findUnique({
    where: {id: attempt.liveExamId},
    select: {rules: true, state: true},
  });
  const rules = liveRules(exam?.rules);
  return {
    ...base,
    integrity: true,
    warningLimit: rules.warningLimit,
    autoSubmitOnLimit: rules.autoSubmitOnLimit,
    showAnswersAfter: rules.releaseAnswers && exam?.state === LiveState.ENDED,
  };
}

// ---------------------------------------------------------------------------
// Starting
// ---------------------------------------------------------------------------

/**
 * Timed papers only. Untimed practice (chapter, concept, question type) is a practice session checked in the browser (v2 §4,
 * `lib/practice`) and never creates an attempt.
 */
export type StartRequest =
  | {
      kind: 'CUSTOM';
      chapterCodes: string[];
      sections?: SectionCode[];
      /** Share of easy, medium and hard questions; absent is any difficulty. */
      mix?: DifficultyMix | null;
      /** Build this one even though a different custom mock is still open. */
      replaceOpen?: boolean;
    }
  | {kind: 'FULL_MOCK'}
  /** A faculty-built model, previous-year or test-series paper (v2 §3). */
  | {kind: 'PAPER'; paperId: string};

/** The open paper a custom-mock Start found, for the builder to offer. */
export interface OpenPaperSummary {
  attemptId: string;
  title: string;
  begun: boolean;
  /** Seconds left on its clock; null before Start. */
  secondsLeft: number | null;
}

export type StartResult =
  | {
      ok: true;
      attemptId: string;
      paperId: string;
      kind: PaperKind;
      questionCount: number;
      /** An open paper was picked up again rather than a new one drawn. */
      resumed: boolean;
    }
  | {ok: false; reason: 'short'; shortCells: ShortCell[]}
  | {ok: false; reason: 'empty'}
  | {ok: false; reason: 'unavailable'}
  | {ok: false; reason: 'open'; open: OpenPaperSummary};

/**
 * Builds a paper and the attempt that goes with it — or hands back the one
 * already open (UI review, 19 Dec 2026).
 *
 * The paper belongs to this student (`forUserId`): a generated mock is one
 * student's draw from the bank and means nothing to anyone else. Faculty-built
 * papers (M9) are the ones with no owner.
 *
 * The attempt is made without a deadline. Its clock starts when the student
 * presses Start on the instructions page (`beginAttempt`), so the minutes
 * spent reading the rules are not exam minutes and a paper nobody began
 * never ends itself or counts.
 *
 * Start resumes: a full mock already open comes back rather than a second one
 * being drawn (the first would otherwise auto-submit later with whatever it
 * held). A custom mock comes back when it was built from the same chapters;
 * a different one already under way is reported as `open` and the builder
 * asks; a different one nobody began is simply replaced.
 */
export async function startAttempt(user: CurrentUser, request: StartRequest): Promise<StartResult> {
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) return {ok: false, reason: 'unavailable'};

  if (request.kind === 'PAPER') return startFixedPaper(context, request.paperId);

  const kind = request.kind === 'FULL_MOCK' ? PaperKind.FULL_MOCK : PaperKind.CUSTOM;
  const open = await stillOpen(context.userId, {kinds: [kind]});

  if (request.kind === 'FULL_MOCK' && open[0]) return resumed(open[0]);

  let selection: CustomSelection | null = null;
  if (request.kind === 'CUSTOM') {
    selection = {
      chapterCodes: [...request.chapterCodes].sort(),
      sections: request.sections ? [...request.sections].sort() : null,
      mix: request.mix ?? null,
    };
    const same = open.find((entry) => entry.custom && sameSelection(entry.custom, selection!));
    if (same) return resumed(same);

    // Only a paper whose clock is running is worth asking about: one nobody
    // began holds nothing, and is replaced without a question.
    const other = open.find((entry) => entry.begun);
    if (other && !request.replaceOpen) {
      return {
        ok: false,
        reason: 'open',
        open: {
          attemptId: other.attemptId,
          title: other.title,
          begun: other.begun,
          secondsLeft: other.secondsLeft,
        },
      };
    }
    // Replacing one nobody began: it holds nothing, so it goes. One already
    // under way keeps running and is submitted at its own deadline — the
    // builder said so before the student chose.
    for (const entry of open) {
      if (!entry.begun) await discardUnbegun(context.userId, entry.attemptId);
    }
  }

  const built = await buildPaper(context, request);
  if (!built.ok) return built;

  const {items, totalMarks, durationMin, title} = built;
  if (items.length === 0) return {ok: false, reason: 'empty'};

  const instantFeedback = INSTANT_FEEDBACK_KINDS.includes(built.kind);

  const paper = await prisma.paper.create({
    data: {
      title,
      kind: built.kind,
      streamId: context.streamId,
      durationMin,
      totalMarks,
      status: PubStatus.PUBLISHED,
      forUserId: context.userId,
      settings: {
        instantFeedback,
        examScreen: EXAM_SCREEN_KINDS.includes(built.kind),
        allowRetake: true,
        // What a custom mock was built from, so the same Start resumes it.
        ...(selection ? {custom: {...selection}} : {}),
      },
      // One student's draw: one JSON value, not ~57 rows (D-117).
      itemList: packItems(items),
    },
    select: {id: true},
  });

  const attempt = await prisma.attempt.create({
    data: {
      userId: context.userId,
      paperId: paper.id,
      shuffleSeed: newShuffleSeed(),
      // No deadline yet: Start on the instructions page sets it.
      deadlineAt: null,
    },
    select: {id: true},
  });

  return {
    ok: true,
    attemptId: attempt.id,
    paperId: paper.id,
    kind: built.kind,
    questionCount: items.length,
    resumed: false,
  };
}

function resumed(open: OpenAttempt): StartResult {
  return {
    ok: true,
    attemptId: open.attemptId,
    paperId: open.paperId,
    kind: open.kind,
    // Not drawn again, so not counted again: the exam page has the paper.
    questionCount: 0,
    resumed: true,
  };
}

/**
 * The open papers of a kind, after closing any whose clock has run out.
 *
 * Closing them here, not leaving them to the sweep, matters for a series
 * paper: one that ran out but was not yet swept would otherwise not count as
 * sat, and a second sitting could be opened beside it.
 */
async function stillOpen(
  userId: string,
  filter: {kinds?: readonly PaperKind[]; paperId?: string},
): Promise<OpenAttempt[]> {
  const all = await openAttemptsOf(userId, filter);
  const live: OpenAttempt[] = [];
  for (const entry of all) {
    if (entry.secondsLeft !== null && entry.secondsLeft <= 0) {
      await finishAttempt({id: userId}, entry.attemptId, SubmitReason.TIMER);
    } else {
      live.push(entry);
    }
  }
  return live;
}

/** Removes a generated paper nobody began: no clock, no answers, no events. */
async function discardUnbegun(userId: string, attemptId: string): Promise<void> {
  const attempt = await prisma.attempt.findFirst({
    where: {id: attemptId, userId, status: AttemptStatus.IN_PROGRESS, deadlineAt: null},
    select: {id: true, paperId: true, paper: {select: {forUserId: true}}},
  });
  if (!attempt || attempt.paper.forUserId !== userId) return;

  await prisma.$transaction([
    prisma.response.deleteMany({where: {attemptId: attempt.id}}),
    prisma.integrityEvent.deleteMany({where: {attemptId: attempt.id}}),
    prisma.attempt.delete({where: {id: attempt.id}}),
    prisma.paper.deleteMany({where: {id: attempt.paperId, forUserId: userId, attempts: {none: {}}}}),
  ]);
}

/**
 * Sits a paper a teacher built, rather than one drawn for this student.
 *
 * The paper is shared, so nothing is created but the attempt. An attempt
 * already open on it is resumed, never doubled. A model or previous-year
 * paper may be sat again; a test-series paper once, and only while its
 * window is open (the series tab says exactly that).
 */
async function startFixedPaper(context: StudentContext, paperId: string): Promise<StartResult> {
  const paper = await prisma.paper.findFirst({
    where: {
      id: paperId,
      streamId: context.streamId,
      status: PubStatus.PUBLISHED,
      kind: {not: PaperKind.LIVE},
    },
    select: {
      id: true,
      kind: true,
      forUserId: true,
      durationMin: true,
      itemList: true,
    },
  });
  if (!paper) return {ok: false, reason: 'unavailable'};

  // Either the series this student is in puts the paper in front of them, or
  // it is a shared model or previous-year paper. Nothing else is startable by
  // id: a generated paper belongs to the student it was drawn for.
  const inSeries = await seriesWindowFor(context, paper.id);
  const shared =
    paper.forUserId === null && (paper.kind === PaperKind.MODEL || paper.kind === PaperKind.PYQ);
  if (!inSeries && !shared) return {ok: false, reason: 'unavailable'};

  // An attempt still open on it is resumed; one whose clock ran out is closed
  // first, so it counts as sat before the series rule below is asked.
  const [open] = await stillOpen(context.userId, {paperId: paper.id});
  if (open) return resumed(open);

  if (inSeries) {
    const now = new Date();
    if (now < inSeries.opensAt || now > inSeries.closesAt)
      return {ok: false, reason: 'unavailable'};
    const sat = await prisma.attempt.count({
      where: {userId: context.userId, paperId: paper.id, status: AttemptStatus.SUBMITTED},
    });
    if (sat > 0) return {ok: false, reason: 'unavailable'};
  }

  // No deadline yet: Start on the instructions page sets it (`beginAttempt`).
  const attempt = await prisma.attempt.create({
    data: {
      userId: context.userId,
      paperId: paper.id,
      shuffleSeed: newShuffleSeed(),
      deadlineAt: null,
    },
    select: {id: true},
  });

  return {
    ok: true,
    attemptId: attempt.id,
    paperId: paper.id,
    kind: paper.kind,
    questionCount: (await itemsOfPaper(paper)).length,
    resumed: false,
  };
}

interface BuiltPaper {
  ok: true;
  kind: PaperKind;
  title: string;
  items: PaperItemRef[];
  totalMarks: number;
  durationMin: number | null;
}

async function buildPaper(
  context: StudentContext,
  request: StartRequest,
): Promise<BuiltPaper | Exclude<StartResult, {ok: true}>> {
  const seedRng = seededRng();

  switch (request.kind) {
    case 'CUSTOM': {
      const codes = context.chapters
        .filter((chapter) => request.chapterCodes.includes(chapter.code))
        .map((chapter) => chapter.code);
      if (codes.length === 0) return {ok: false, reason: 'unavailable'};

      const bank = await loadBank(context, {chapterCodes: codes});
      const made = generateCustomMock(
        context.blueprint,
        bank,
        {chapterCodes: codes, sections: request.sections, mix: request.mix},
        seedRng,
      );
      return made.ok
        ? {
            ok: true,
            kind: PaperKind.CUSTOM,
            title: `Custom mock · ${codes.length} chapter${codes.length === 1 ? '' : 's'}`,
            ...made.paper,
          }
        : {ok: false, reason: 'short', shortCells: made.shortCells};
    }

    case 'PAPER':
      // Started by `startFixedPaper`; there is nothing to build.
      return {ok: false, reason: 'unavailable'};

    case 'FULL_MOCK': {
      const bank = await loadBank(context);
      const made = generateFullMock(context.blueprint, bank, seedRng);
      return made.ok
        ? {
            ok: true,
            kind: PaperKind.FULL_MOCK,
            title: `Mock test · ${context.streamName}`,
            ...made.paper,
          }
        : {ok: false, reason: 'short', shortCells: made.shortCells};
    }
  }
}

/**
 * The generator's own randomness, which decides WHICH questions a paper gets.
 * The attempt's `shuffleSeed` is a different seed and decides the order they
 * are shown in: a paper is drawn once, and displayed as often as the student
 * reloads.
 */
function seededRng() {
  return mulberry32(newShuffleSeed());
}

// ---------------------------------------------------------------------------
// Taking
// ---------------------------------------------------------------------------

export interface PracticeQuestion extends ViewQuestion {
  /** The verdict, once this question has been answered. */
  result: AnswerResult | null;
  /** What the student put, for a review after the paper closed. */
  given: DisplayAnswer;
  /**
   * Q6, pair by pair: the right-column item the student matched, and — once
   * answers are released — whether it was right. In `pairs` order.
   */
  pairsGiven?: {questionId: string; given: string | null; isCorrect: boolean | null}[];
  /**
   * Q7/Q8 once a teacher has marked it, when the student may see the marks:
   * always for a practice paper, and for a live exam when its rules release
   * Q7/Q8 marks (`releaseQ7Q8`, spec §12.3).
   */
  teacherMark: {marksAwarded: number; remark: string | null} | null;
}

export interface PracticeView {
  attemptId: string;
  paperId: string;
  kind: PaperKind;
  title: string;
  instantFeedback: boolean;
  status: AttemptStatus;
  totalMarks: number;
  scoreTotal: number | null;
  questions: PracticeQuestion[];
}

/**
 * The paper as this student's screen needs it — with nothing in it that would
 * answer a question (spec §8.3).
 *
 * A question they have already answered carries its verdict, because they have
 * seen it; one they have not carries `result: null`.
 *
 * The same function answers `/s/review/[attemptId]` after an exam-screen
 * paper is submitted — the question is identical ("what was the answer?") and
 * so is the rule that decides it: has this student earned the right to see it
 * yet. During practice that is immediate; after an exam it is submission plus
 * the paper's own release setting (spec §12.2).
 */
export async function practiceView(
  user: CurrentUser,
  attemptId: string,
): Promise<PracticeView | null> {
  const loaded = await loadAttemptFor(user, attemptId);
  if (!loaded) return null;

  const {attempt, paper, items, questions, settings} = loaded;

  const released =
    attempt.status === AttemptStatus.SUBMITTED &&
    (await attemptSettings(attempt, paper)).showAnswersAfter;
  const marksShown =
    attempt.status === AttemptStatus.SUBMITTED && (await manualMarksReleased(attempt));

  const responses = await responsesOf(attempt);

  const answered = new Map(responses.map((response) => [response.questionId, response]));

  const view = buildPaperView(attempt.shuffleSeed, items, questions.map(toStoredQuestion));

  const byId = new Map(questions.map((question) => [question.id, question]));

  const flat: PracticeQuestion[] = view.flatMap((section) =>
    section.questions.map((question) => {
      const ids = question.pairs
        ? question.pairs.map((pair) => pair.questionId)
        : [question.questionId];
      const done = ids.every((id) => answered.has(id));

      const manual = question.type === 'SHORT' || question.type === 'CODE';
      const row = answered.get(question.questionId);

      return {
        ...question,
        given: givenAnswer(question, ids, answered),
        pairsGiven: question.pairs?.map((pair) => {
          const entry = answered.get(pair.questionId);
          return {
            questionId: pair.questionId,
            given: typeof entry?.answer === 'string' ? entry.answer : null,
            isCorrect: released ? entry?.isCorrect === true : null,
          };
        }),
        teacherMark:
          manual && marksShown && row?.checkedAt && row.marksAwarded !== null
            ? {marksAwarded: row.marksAwarded, remark: row.remark ?? null}
            : null,
        // During practice the answer appears only once the question has been
        // attempted. In a review after the paper closed it appears for every
        // question, answered or not — a student who left Q1.4 blank needs to
        // know what went there more than anyone.
        result:
          released || (done && settings.instantFeedback)
            ? verdictFor(ids, byId, answered, attempt.shuffleSeed, question)
            : null,
      };
    }),
  );

  return {
    attemptId: attempt.id,
    paperId: paper.id,
    kind: paper.kind,
    title: paper.title,
    instantFeedback: settings.instantFeedback,
    status: attempt.status,
    totalMarks: paper.totalMarks,
    scoreTotal: attempt.scoreTotal,
    questions: flat,
  };
}

/**
 * May the student see what a teacher gave their Q7/Q8? On their own paper,
 * yes; in a live exam, when the exam's rules release Q7/Q8 marks.
 */
async function manualMarksReleased(attempt: {liveExamId: string | null}): Promise<boolean> {
  if (!attempt.liveExamId) return true;
  const exam = await prisma.liveExam.findUnique({
    where: {id: attempt.liveExamId},
    select: {rules: true},
  });
  return liveRules(exam?.rules).releaseQ7Q8;
}

/**
 * What the student wrote, as text.
 *
 * A review shows the answer they gave, and for Q7 and Q8 that is the only
 * thing on the screen worth reading. The choice types are already drawn from
 * `result.correct` against the options, so this is the long-form answer.
 */
function givenAnswer(
  question: ViewQuestion,
  ids: readonly string[],
  answered: Map<string, {answer: unknown}>,
): DisplayAnswer {
  if (question.pairs) return {kind: 'none'};

  const value = answered.get(ids[0] ?? '')?.answer;
  if (typeof value === 'string') return {kind: 'text', value};
  if (typeof value === 'boolean') return {kind: 'bool', value};
  if (typeof value === 'number') return {kind: 'choice', indexes: [value]};
  if (Array.isArray(value)) {
    return {kind: 'choice', indexes: value.filter((entry) => Number.isInteger(entry))};
  }
  return {kind: 'none'};
}

// ---------------------------------------------------------------------------
// Answering
// ---------------------------------------------------------------------------

/** The verdict on one displayed question, as the review screen draws it. */
export interface AnswerResult {
  isCorrect: boolean;
  marksAwarded: number;
  marksPossible: number;
  correct: CorrectAnswerView;
  explanation: string | null;
}

/** A bank question as every path in this file reads it. */
interface StoredQuestionRow {
  id: string;
  type: QuestionTypeCode;
  body: string;
  options: unknown;
  answerKey: unknown;
  acceptedAnswers: string[];
  explanation: string | null;
  marks: number;
  codeLanguage: string | null;
  conceptId: string;
}

function verdictFor(
  ids: readonly string[],
  byId: Map<string, StoredQuestionRow>,
  responses: Map<string, {isCorrect: boolean | null; marksAwarded: number | null}>,
  seed: number,
  shown: ViewQuestion,
): AnswerResult {
  const marksAwarded = ids.reduce((total, id) => total + (responses.get(id)?.marksAwarded ?? 0), 0);
  const marksPossible = ids.reduce((total, id) => total + (byId.get(id)?.marks ?? 0), 0);
  const isCorrect = ids.every((id) => responses.get(id)?.isCorrect === true);

  return {
    isCorrect,
    marksAwarded,
    marksPossible,
    correct: correctAnswerView(ids, byId, seed, shown),
    explanation: byId.get(ids[0]!)?.explanation ?? null,
  };
}

// ---------------------------------------------------------------------------
// Finishing
// ---------------------------------------------------------------------------

export interface AttemptResult {
  attemptId: string;
  paperId: string;
  kind: PaperKind;
  title: string;
  scoreAuto: number;
  scoreTotal: number | null;
  totalMarks: number;
  manualPending: boolean;
  answered: number;
  correct: number;
  questionCount: number;
}

/**
 * Closes an attempt and scores what a machine can (spec §9.3).
 *
 * The roll-ups are written here rather than queued. Spec §9.3 puts them on
 * BullMQ, which is right for a 300-student live exam; for a five-question quick
 * test it would mean the concept's dot on the syllabus tree moves a second or
 * two after the student has gone back to look at it (DECISIONS.md D-45).
 */
export async function finishAttempt(
  user: {id: string},
  attemptId: string,
  reason: SubmitReason = SubmitReason.USER,
): Promise<AttemptResult | null> {
  const loaded = await loadAttemptFor(user, attemptId);
  if (!loaded) return null;

  const {attempt, paper, items, questions} = loaded;

  // Submitting twice must not score twice, and the second caller is usually
  // the deadline job arriving a moment after the student pressed Submit.
  if (attempt.status !== AttemptStatus.IN_PROGRESS) return null;
  const rules = await scoringRules();

  const responses = await prisma.response.findMany({where: {attemptId: attempt.id}});
  const byId = new Map(questions.map((question) => [question.id, question]));

  // Named apart from the imported `scoreAuto`, which this loop calls.
  let autoMarks = 0;
  let correct = 0;
  const scored: {questionId: string; score: Score}[] = [];

  for (const response of responses) {
    const question = byId.get(response.questionId);
    if (!question || !isAutoChecked(question.type)) continue;

    const score = scoreAuto(scorable(question), response.answer as never, rules);
    if (!score) continue;
    scored.push({questionId: question.id, score});
    autoMarks += score.marksAwarded;
    if (score.isCorrect) correct += 1;
  }

  // A teacher is owed a mark only for a Q7/Q8 answer that was written and can
  // count — not for a paper that merely HAS Q7/Q8. A paper with every Q7/Q8
  // left blank used to wait "awaiting check" for ever, because nothing in it
  // would ever be marked to release its total (UI review, 19 Dec 2026).
  const hasManual = items.some(
    (item) => item.section === 'Q7' || item.section.startsWith('Q8'),
  );
  const manualPending =
    hasManual &&
    manualPendingAtSubmit(items, responses, await shortAttemptFor(paper.id), rules);

  await prisma.$transaction([
    ...scored.map(({questionId, score}) =>
      prisma.response.update({
        where: {attemptId_questionId: {attemptId: attempt.id, questionId}},
        data: {isCorrect: score.isCorrect, marksAwarded: score.marksAwarded},
      }),
    ),
    prisma.attempt.update({
      where: {id: attempt.id},
      data: {
        status: AttemptStatus.SUBMITTED,
        submittedAt: new Date(),
        submitReason: reason,
        scoreAuto: autoMarks,
        // Nothing to mark: the manual half is a settled zero, not a pending one.
        ...(hasManual && !manualPending ? {scoreManual: 0} : {}),
        scoreTotal: manualPending ? null : autoMarks,
        manualPending,
      },
    }),
  ]);

  await rollUp(user.id, scored, byId);
  await cancelAutoSubmit(attempt.id);
  // Nothing left for a teacher: fold the answers into the attempt (v2 §7).
  if (!manualPending) await packIfDone(attempt.id);

  return {
    attemptId: attempt.id,
    paperId: paper.id,
    kind: paper.kind,
    title: paper.title,
    scoreAuto: autoMarks,
    scoreTotal: manualPending ? null : autoMarks,
    totalMarks: paper.totalMarks,
    manualPending,
    answered: responses.filter((response) => response.answer !== null).length,
    correct,
    questionCount: questions.length,
  };
}

/**
 * Does a just-submitted paper owe a teacher any mark?
 *
 * The same rule the checking screens use (`manualTotal`'s `pending`), at the
 * moment nothing is marked yet: a written Q7 answer that can count, or any
 * written Q8 option. Blank answers never need a mark, and neither does a Q7
 * answer beyond the first N under the first-attempted rule.
 */
export function manualPendingAtSubmit(
  items: readonly {section: string; position: number; questionId: string}[],
  responses: readonly {questionId: string; answer: unknown}[],
  shortAttempt: number,
  rules: ScoringRules,
): boolean {
  const answers = new Map(responses.map((response) => [response.questionId, response.answer]));
  const manual: ManualResponse[] = items
    .filter((item) => item.section === 'Q7' || item.section.startsWith('Q8'))
    .map((item) => {
      const answer = answers.get(item.questionId);
      return {
        questionId: item.questionId,
        section: item.section,
        position: item.position,
        attempted: typeof answer === 'string' && answer.trim().length > 0,
        checked: false,
        marksAwarded: null,
      };
    });
  return manual.length > 0 && manualTotal(manual, shortAttempt, rules).pending;
}

/**
 * Concept and question-type roll-ups (spec §14.1).
 *
 * These are what the syllabus tree's dots, the weak-concept list and the
 * question-type bars read, so they are written with the attempt rather than
 * computed on every page load.
 */
async function rollUp(
  userId: string,
  scored: readonly {questionId: string; score: Score}[],
  byId: Map<string, StoredQuestionRow>,
): Promise<void> {
  const now = new Date();

  for (const {questionId, score} of scored) {
    const question = byId.get(questionId);
    if (!question) continue;

    await prisma.conceptStat.upsert({
      where: {userId_conceptId: {userId, conceptId: question.conceptId}},
      create: {
        userId,
        conceptId: question.conceptId,
        attempts: 1,
        correct: score.isCorrect ? 1 : 0,
        lastAt: now,
      },
      update: {
        attempts: {increment: 1},
        correct: {increment: score.isCorrect ? 1 : 0},
        lastAt: now,
      },
    });

    await prisma.typeStat.upsert({
      where: {userId_qtype: {userId, qtype: question.type}},
      create: {
        userId,
        qtype: question.type,
        attempts: 1,
        correct: score.marksAwarded,
        possible: question.marks,
      },
      update: {
        attempts: {increment: 1},
        correct: {increment: score.marksAwarded},
        possible: {increment: question.marks},
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Shared loading
// ---------------------------------------------------------------------------

/**
 * Takes an id rather than a `CurrentUser` so the auto-submit worker can use
 * it too — but it still takes one, and still scopes the query by it. There is
 * no "load this attempt" that skips whose it is.
 */
export async function loadAttemptFor(user: {id: string}, attemptId: string) {
  const attempt = await prisma.attempt.findFirst({
    where: {id: attemptId, userId: user.id},
  });
  if (!attempt) return null;

  const paper = await prisma.paper.findUnique({where: {id: attempt.paperId}});
  if (!paper) return null;

  // Packed (a generated paper, D-117) or rows (a shared one).
  const items = await itemsOfPaper(paper);

  const questions = await prisma.question.findMany({
    where: {id: {in: items.map((item) => item.questionId)}},
    select: {
      id: true,
      type: true,
      body: true,
      options: true,
      answerKey: true,
      acceptedAnswers: true,
      explanation: true,
      marks: true,
      codeLanguage: true,
      conceptId: true,
    },
  });

  return {attempt, paper, items, questions, settings: paperSettings(paper.settings)};
}

export function toStoredQuestion(question: StoredQuestionRow): ViewableQuestion {
  return {
    id: question.id,
    type: question.type,
    body: question.body,
    marks: question.marks,
    codeLanguage: question.codeLanguage,
    options: question.options as ViewableQuestion['options'],
    matchRight: typeof question.answerKey === 'string' ? question.answerKey : null,
  };
}
