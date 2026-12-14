import {AttemptStatus, PaperKind, PubStatus, SubmitReason} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import type {SectionCode} from '../engine/blueprint';
import {
  type BankQuestion,
  type ShortCell,
  generateChapterTest,
  generateConceptTest,
  generateCustomMock,
  generateFullMock,
  generateMistakesPractice,
  generateQuickTest,
} from '../engine/paper';
import {mulberry32, newShuffleSeed} from '../engine/random';
import {
  type Score,
  type ScoringRules,
  acceptedSpellings,
  isAutoChecked,
  scoreAuto,
} from '../engine/score';
import {
  type PaperItemRef,
  type ViewQuestion,
  type ViewableQuestion,
  buildPaperView,
  matchRightColumn,
  optionOrder,
  toCanonicalIndex,
  toCanonicalIndexes,
} from '../engine/view';
import {prisma} from '../prisma';
import type {QuestionTypeCode} from '../questions/definition';
import {scoringRules} from '../scoring';
import {type StudentContext, loadBank, studentContext} from './context';
import {cancelAutoSubmit, scheduleAutoSubmit} from './queue';

/**
 * Starting, taking and finishing a practice paper (spec §8, §9, §12.2).
 *
 * The rule that shapes this file: a student's browser is never told anything
 * it has not earned. `practiceView` sends the questions with no key attached;
 * `answerPractice` checks one question on the server and sends back the verdict
 * for that one question only. An instant-feedback test is instant because the
 * server answers quickly, not because the answers were sitting in the page.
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

// ---------------------------------------------------------------------------
// Starting
// ---------------------------------------------------------------------------

export type StartRequest =
  | {kind: 'QUICK'; conceptId: string}
  | {kind: 'CONCEPT'; conceptIds: string[]}
  | {kind: 'CHAPTER'; chapterCode: string}
  | {kind: 'PRACTICE'}
  | {kind: 'BOOKMARKS'}
  | {kind: 'CUSTOM'; chapterCodes: string[]; sections?: SectionCode[]}
  | {kind: 'FULL_MOCK'}
  /** A faculty-built model, previous-year or test-series paper (v2 §3). */
  | {kind: 'PAPER'; paperId: string};

export type StartResult =
  | {ok: true; attemptId: string; paperId: string; kind: PaperKind; questionCount: number}
  | {ok: false; reason: 'short'; shortCells: ShortCell[]}
  | {ok: false; reason: 'empty'}
  | {ok: false; reason: 'unavailable'};

/**
 * Builds a paper and the attempt that goes with it.
 *
 * The paper belongs to this student (`forUserId`): a generated mock is one
 * student's draw from the bank and means nothing to anyone else. Faculty-built
 * papers (M9) are the ones with no owner.
 */
export async function startAttempt(user: CurrentUser, request: StartRequest): Promise<StartResult> {
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) return {ok: false, reason: 'unavailable'};

  if (request.kind === 'PAPER') return startFixedPaper(context, request.paperId);

  const built = await buildPaper(context, request);
  if (!built.ok) return built;

  const {items, totalMarks, durationMin, title, kind} = built;
  if (items.length === 0) return {ok: false, reason: 'empty'};

  const instantFeedback = INSTANT_FEEDBACK_KINDS.includes(kind);

  const paper = await prisma.paper.create({
    data: {
      title,
      kind,
      streamId: context.streamId,
      durationMin,
      totalMarks,
      status: PubStatus.PUBLISHED,
      forUserId: context.userId,
      settings: {
        instantFeedback,
        examScreen: EXAM_SCREEN_KINDS.includes(kind),
        allowRetake: true,
      },
      items: {
        create: items.map((item) => ({
          section: item.section,
          position: item.position,
          questionId: item.questionId,
          orGroup: item.orGroup,
        })),
      },
    },
    select: {id: true},
  });

  const deadlineAt = durationMin ? new Date(Date.now() + durationMin * 60_000) : null;

  const attempt = await prisma.attempt.create({
    data: {
      userId: context.userId,
      paperId: paper.id,
      shuffleSeed: newShuffleSeed(),
      deadlineAt,
    },
    select: {id: true},
  });

  // The server ends the paper, not the browser (spec §10.2).
  if (deadlineAt) await scheduleAutoSubmit(attempt.id, context.userId, deadlineAt);

  return {
    ok: true,
    attemptId: attempt.id,
    paperId: paper.id,
    kind,
    questionCount: items.length,
  };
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
      _count: {select: {items: true}},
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

  const open = await prisma.attempt.findFirst({
    where: {userId: context.userId, paperId: paper.id, status: AttemptStatus.IN_PROGRESS},
    select: {id: true},
  });
  if (open) {
    return {
      ok: true,
      attemptId: open.id,
      paperId: paper.id,
      kind: paper.kind,
      questionCount: paper._count.items,
    };
  }

  if (inSeries) {
    const now = new Date();
    if (now < inSeries.opensAt || now > inSeries.closesAt) return {ok: false, reason: 'unavailable'};
    const sat = await prisma.attempt.count({
      where: {userId: context.userId, paperId: paper.id, status: AttemptStatus.SUBMITTED},
    });
    if (sat > 0) return {ok: false, reason: 'unavailable'};
  }

  const deadlineAt = paper.durationMin ? new Date(Date.now() + paper.durationMin * 60_000) : null;
  const attempt = await prisma.attempt.create({
    data: {
      userId: context.userId,
      paperId: paper.id,
      shuffleSeed: newShuffleSeed(),
      deadlineAt,
    },
    select: {id: true},
  });
  if (deadlineAt) await scheduleAutoSubmit(attempt.id, context.userId, deadlineAt);

  return {
    ok: true,
    attemptId: attempt.id,
    paperId: paper.id,
    kind: paper.kind,
    questionCount: paper._count.items,
  };
}

/** The window of the series item that puts this paper in front of this student. */
async function seriesWindowFor(context: StudentContext, paperId: string) {
  const batches = await prisma.batchStudent.findMany({
    where: {studentId: context.userId},
    select: {batchId: true},
  });
  if (batches.length === 0) return null;
  return prisma.testSeriesItem.findFirst({
    where: {
      paperId,
      series: {streamId: context.streamId, batchIds: {hasSome: batches.map((row) => row.batchId)}},
    },
    select: {opensAt: true, closesAt: true},
  });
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
    case 'QUICK': {
      const concept = await conceptIn(context, request.conceptId);
      if (!concept) return {ok: false, reason: 'unavailable'};

      const bank = await loadBank(context, {conceptIds: [concept.id]});
      const made = generateQuickTest(bank, concept.id, seedRng);
      return made.ok
        ? {
            ok: true,
            kind: PaperKind.QUICK,
            title: `Quick test · ${concept.name}`,
            ...made.paper,
          }
        : {ok: false, reason: 'short', shortCells: made.shortCells};
    }

    case 'CONCEPT': {
      const concepts = await conceptsIn(context, request.conceptIds);
      if (concepts.length === 0) return {ok: false, reason: 'unavailable'};

      const bank = await loadBank(context, {conceptIds: concepts.map((c) => c.id)});
      const made = generateConceptTest(
        bank,
        concepts.map((concept) => concept.id),
        seedRng,
      );
      return made.ok
        ? {
            ok: true,
            kind: PaperKind.CONCEPT,
            title:
              concepts.length === 1
                ? `Concept test · ${concepts[0]!.name}`
                : `Concept test · ${concepts.length} concepts`,
            ...made.paper,
          }
        : {ok: false, reason: 'short', shortCells: made.shortCells};
    }

    case 'CHAPTER': {
      const chapter = context.chapters.find((entry) => entry.code === request.chapterCode);
      if (!chapter) return {ok: false, reason: 'unavailable'};

      const bank = await loadBank(context, {chapterCodes: [chapter.code]});
      const made = generateChapterTest(context.blueprint, bank, chapter.code, seedRng);
      return made.ok
        ? {
            ok: true,
            kind: PaperKind.CHAPTER,
            title: `Chapter test · ${chapter.number} ${chapter.name}`,
            ...made.paper,
          }
        : {ok: false, reason: 'short', shortCells: made.shortCells};
    }

    case 'PRACTICE': {
      const wrong = await mistakeQuestions(context);
      const made = generateMistakesPractice(wrong, context.blueprint);
      return made.ok
        ? {ok: true, kind: PaperKind.PRACTICE, title: 'My mistakes', ...made.paper}
        : {ok: false, reason: 'short', shortCells: made.shortCells};
    }

    case 'BOOKMARKS': {
      // Same generator as the mistakes run: a list of questions the student
      // chose, newest first, in whatever order they bookmarked them.
      const saved = await bookmarkedQuestions(context);
      const made = generateMistakesPractice(saved, context.blueprint);
      return made.ok
        ? {ok: true, kind: PaperKind.PRACTICE, title: 'My bookmarks', ...made.paper}
        : {ok: false, reason: 'short', shortCells: made.shortCells};
    }

    case 'CUSTOM': {
      const codes = context.chapters
        .filter((chapter) => request.chapterCodes.includes(chapter.code))
        .map((chapter) => chapter.code);
      if (codes.length === 0) return {ok: false, reason: 'unavailable'};

      const bank = await loadBank(context, {chapterCodes: codes});
      const made = generateCustomMock(
        context.blueprint,
        bank,
        {chapterCodes: codes, sections: request.sections},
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
            title: `Full mock · ${context.streamName}`,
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

async function conceptIn(context: StudentContext, conceptId: string) {
  return prisma.concept.findFirst({
    where: {
      id: conceptId,
      versionId: context.versionId,
      topic: {chapter: {subjectId: context.subjectId}},
    },
    select: {id: true, name: true, code: true},
  });
}

async function conceptsIn(context: StudentContext, conceptIds: readonly string[]) {
  return prisma.concept.findMany({
    where: {
      id: {in: [...conceptIds]},
      versionId: context.versionId,
      topic: {chapter: {subjectId: context.subjectId}},
    },
    select: {id: true, name: true, code: true},
  });
}

/**
 * Questions this student has got wrong, most recently first (spec §8.1).
 *
 * "Wrong" is the latest word on it: a question answered wrongly in October and
 * right in November is not a mistake any more, and putting it back in front of
 * the student would be busywork.
 */
/** The questions this student bookmarked, newest first. */
async function bookmarkedQuestions(context: StudentContext): Promise<BankQuestion[]> {
  const saved = await prisma.bookmark.findMany({
    where: {userId: context.userId},
    orderBy: {createdAt: 'desc'},
    select: {questionId: true},
  });
  if (saved.length === 0) return [];

  // `loadBank` is the scope check: a bookmark kept from last year's syllabus,
  // or from a question since archived, simply is not in it.
  const bank = await loadBank(context);
  const byId = new Map(bank.map((question) => [question.id, question]));
  return saved.flatMap((row) => {
    const question = byId.get(row.questionId);
    return question ? [question] : [];
  });
}

async function mistakeQuestions(context: StudentContext): Promise<BankQuestion[]> {
  const responses = await prisma.response.findMany({
    where: {attempt: {userId: context.userId}, isCorrect: {not: null}},
    orderBy: {attempt: {startedAt: 'desc'}},
    select: {questionId: true, isCorrect: true},
  });

  const latest = new Map<string, boolean>();
  for (const response of responses) {
    if (!latest.has(response.questionId)) latest.set(response.questionId, response.isCorrect!);
  }

  const wrongIds = [...latest.entries()]
    .filter(([, correct]) => !correct)
    .map(([questionId]) => questionId);
  if (wrongIds.length === 0) return [];

  const bank = await loadBank(context);
  const byId = new Map(bank.map((question) => [question.id, question]));
  return wrongIds.flatMap((id) => {
    const question = byId.get(id);
    return question ? [question] : [];
  });
}

// ---------------------------------------------------------------------------
// Taking
// ---------------------------------------------------------------------------

export interface PracticeQuestion extends ViewQuestion {
  bookmarked: boolean;
  /** The verdict, once this question has been answered. */
  result: AnswerResult | null;
  /** What the student put, for a review after the paper closed. */
  given: DisplayAnswer;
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
  const rules = await scoringRules();

  const released =
    attempt.status === AttemptStatus.SUBMITTED && examSettings(paper.settings).showAnswersAfter;

  const [responses, bookmarks] = await Promise.all([
    prisma.response.findMany({where: {attemptId: attempt.id}}),
    prisma.bookmark.findMany({
      where: {userId: user.id, questionId: {in: questions.map((question) => question.id)}},
      select: {questionId: true},
    }),
  ]);

  const answered = new Map(responses.map((response) => [response.questionId, response]));
  const bookmarked = new Set(bookmarks.map((row) => row.questionId));

  const view = buildPaperView(attempt.shuffleSeed, items, questions.map(toStoredQuestion));

  const byId = new Map(questions.map((question) => [question.id, question]));

  const flat: PracticeQuestion[] = view.flatMap((section) =>
    section.questions.map((question) => {
      const ids = question.pairs
        ? question.pairs.map((pair) => pair.questionId)
        : [question.questionId];
      const done = ids.every((id) => answered.has(id));

      return {
        ...question,
        bookmarked: ids.some((id) => bookmarked.has(id)),
        given: givenAnswer(question, ids, answered),
        // During practice the answer appears only once the question has been
        // attempted. In a review after the paper closed it appears for every
        // question, answered or not — a student who left Q1.4 blank needs to
        // know what went there more than anyone.
        result:
          released || (done && settings.instantFeedback)
            ? verdictFor(ids, byId, answered, attempt.shuffleSeed, question, rules)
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

export type DisplayAnswer =
  | {kind: 'text'; value: string}
  | {kind: 'bool'; value: boolean}
  | {kind: 'choice'; indexes: number[]}
  | {kind: 'match'; rightIndex: number}
  | {kind: 'none'};

export interface AnswerInput {
  questionId: string;
  answer: DisplayAnswer;
}

/** What the right answer was, in the space the screen is drawing in. */
export interface CorrectAnswerView {
  text?: string;
  bool?: boolean;
  /** Display indexes, so the screen can tick them without re-ordering. */
  indexes?: number[];
  pairs?: {questionId: string; rightIndex: number}[];
}

export interface AnswerResult {
  isCorrect: boolean;
  marksAwarded: number;
  marksPossible: number;
  correct: CorrectAnswerView;
  explanation: string | null;
}

export type AnswerOutcome =
  | {ok: true; result: AnswerResult | null}
  | {ok: false; reason: 'gone' | 'closed' | 'unknown-question'};

/**
 * Saves one displayed question's answer and, on a practice paper, says how it
 * went.
 *
 * It takes a list because Q6 is four bank questions behind one screen control
 * (D-16): the student fills in four selects and presses one button.
 */
export async function answerPractice(
  user: CurrentUser,
  attemptId: string,
  inputs: readonly AnswerInput[],
): Promise<AnswerOutcome> {
  const loaded = await loadAttemptFor(user, attemptId);
  if (!loaded) return {ok: false, reason: 'gone'};

  const {attempt, items, questions, settings} = loaded;
  if (attempt.status !== AttemptStatus.IN_PROGRESS) return {ok: false, reason: 'closed'};

  const byId = new Map(questions.map((question) => [question.id, question]));
  if (inputs.some((input) => !byId.has(input.questionId))) {
    return {ok: false, reason: 'unknown-question'};
  }

  const rules = await scoringRules();
  const rightColumn = matchRightColumn(attempt.shuffleSeed, items, questions.map(toStoredQuestion));

  for (const input of inputs) {
    const question = byId.get(input.questionId)!;
    const canonical = toCanonicalAnswer(input.answer, question, attempt.shuffleSeed, rightColumn);
    const score = isAutoChecked(question.type)
      ? scoreAuto(scorable(question), canonical, rules)
      : null;

    await prisma.response.upsert({
      where: {attemptId_questionId: {attemptId: attempt.id, questionId: question.id}},
      create: {
        attemptId: attempt.id,
        questionId: question.id,
        answer: canonical as never,
        visited: true,
        isCorrect: score?.isCorrect ?? null,
        marksAwarded: score?.marksAwarded ?? null,
      },
      update: {
        answer: canonical as never,
        visited: true,
        isCorrect: score?.isCorrect ?? null,
        marksAwarded: score?.marksAwarded ?? null,
      },
    });
  }

  if (!settings.instantFeedback) return {ok: true, result: null};

  const answered = await prisma.response.findMany({
    where: {attemptId: attempt.id, questionId: {in: inputs.map((input) => input.questionId)}},
  });
  const responses = new Map(answered.map((response) => [response.questionId, response]));

  const view = buildPaperView(attempt.shuffleSeed, items, questions.map(toStoredQuestion));
  const shown = view
    .flatMap((section) => section.questions)
    .find((question) =>
      question.pairs
        ? question.pairs.some((pair) => pair.questionId === inputs[0]?.questionId)
        : question.questionId === inputs[0]?.questionId,
    );
  if (!shown) return {ok: false, reason: 'unknown-question'};

  const ids = shown.pairs ? shown.pairs.map((pair) => pair.questionId) : [shown.questionId];

  return {
    ok: true,
    result: verdictFor(ids, byId, responses, attempt.shuffleSeed, shown, rules),
  };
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
  rules: ScoringRules,
): AnswerResult {
  const marksAwarded = ids.reduce((total, id) => total + (responses.get(id)?.marksAwarded ?? 0), 0);
  const marksPossible = ids.reduce((total, id) => total + (byId.get(id)?.marks ?? 0), 0);
  const isCorrect = ids.every((id) => responses.get(id)?.isCorrect === true);

  return {
    isCorrect,
    marksAwarded,
    marksPossible,
    correct: correctAnswerView(ids, byId, seed, shown, rules),
    explanation: byId.get(ids[0]!)?.explanation ?? null,
  };
}

function correctAnswerView(
  ids: readonly string[],
  byId: Map<string, StoredQuestionRow>,
  seed: number,
  shown: ViewQuestion,
  rules: ScoringRules,
): CorrectAnswerView {
  const first = byId.get(ids[0]!);
  if (!first) return {};

  switch (first.type) {
    case 'FIB':
      return {text: acceptedSpellings(scorable(first))[0] ?? ''};
    case 'TF':
      return {bool: first.answerKey === true};
    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3': {
      const count = Array.isArray(first.options) ? first.options.length : 0;
      const order = optionOrder(seed, first.id, count);
      const canonical = Array.isArray(first.answerKey)
        ? (first.answerKey as number[])
        : typeof first.answerKey === 'number'
          ? [first.answerKey]
          : [];
      // order[display] = canonical, so the screen's index is the position of
      // the canonical one inside the order.
      return {indexes: canonical.map((index) => order.indexOf(index)).filter((i) => i >= 0)};
    }
    case 'MATCH': {
      const right = shown.rightColumn ?? [];
      return {
        pairs: ids.map((id) => {
          const question = byId.get(id);
          const key = typeof question?.answerKey === 'string' ? question.answerKey : '';
          return {questionId: id, rightIndex: right.indexOf(key)};
        }),
      };
    }
    default:
      void rules;
      return {};
  }
}

/** Maps what the screen sent into what the bank means (spec §8.2). */
export function toCanonicalAnswer(
  answer: DisplayAnswer,
  question: {id: string; type: QuestionTypeCode; options: unknown},
  seed: number,
  rightColumn: readonly string[],
): string | boolean | number | number[] | null {
  switch (answer.kind) {
    case 'none':
      return null;
    case 'text':
      return answer.value;
    case 'bool':
      return answer.value;
    case 'match':
      return rightColumn[answer.rightIndex] ?? null;
    case 'choice': {
      const count = Array.isArray(question.options) ? question.options.length : 0;
      const order = optionOrder(seed, question.id, count);
      if (question.type === 'MCQ1') {
        return toCanonicalIndex(order, answer.indexes[0] ?? -1);
      }
      return toCanonicalIndexes(order, answer.indexes);
    }
  }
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

  const {attempt, paper, questions} = loaded;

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

  const manualPending = questions.some((question) => !isAutoChecked(question.type));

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
        scoreTotal: manualPending ? null : autoMarks,
        manualPending,
      },
    }),
  ]);

  await rollUp(user.id, scored, byId);
  await cancelAutoSubmit(attempt.id);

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

  const paper = await prisma.paper.findUnique({
    where: {id: attempt.paperId},
    include: {items: {orderBy: [{section: 'asc'}, {position: 'asc'}]}},
  });
  if (!paper) return null;

  const questions = await prisma.question.findMany({
    where: {id: {in: paper.items.map((item) => item.questionId)}},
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

  const items: PaperItemRef[] = paper.items.map((item) => ({
    section: item.section as SectionCode,
    position: item.position,
    questionId: item.questionId,
    orGroup: item.orGroup,
  }));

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

function scorable(question: StoredQuestionRow) {
  return {
    type: question.type,
    answerKey: question.answerKey,
    acceptedAnswers: question.acceptedAnswers,
    marks: question.marks,
  };
}
