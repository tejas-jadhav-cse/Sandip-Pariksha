import {AttemptStatus, type PaperKind} from '@prisma/client';
import {audit} from '../audit';
import type {CurrentUser} from '../auth/current-user';
import {type SectionCode} from '../engine/blueprint';
import {rollUpManualMark} from '../analytics/rollup';
import {type ManualResponse, manualTotal} from '../engine/score';
import {prisma} from '../prisma';
import {packIfDone, paperAnswers, responsesOf, unpackAttempt} from '../attempts/packed';
import {itemsOfPaper} from '../attempts/paper-items';
import type {QuestionTypeCode} from '../questions/definition';
import {scoringRules} from '../scoring';
import {type LockHolder, heldLocks, releaseLock, takeLock} from './locks';

/**
 * Q7 and Q8 checking (spec §12.3, §9.3).
 *
 * Q1–Q6 are marked by the machine the moment a paper is submitted; these
 * twenty marks are a person's, and until that person has been through them a
 * student has no total out of eighty. Everything here is shaped by that: the
 * work is split by QUESTION rather than by student so two teachers can mark
 * the same question across a class and stay in one frame of mind, names are
 * hidden by default, and the student's total is recomputed and released the
 * moment the last answer that counts has a mark on it.
 *
 * The two board rules about what counts — Q7's five of eight, Q8's better of
 * two — live in `manualTotal` and are applied to the whole paper on every
 * save. They cannot be applied one answer at a time, which is also why a
 * checker is never asked whether an answer counts: the screen tells them.
 */

/** How many Q7 answers count, when the paper's blueprint does not say. */
/** Q7 offers eight and counts five, unless the blueprint says otherwise. */
export const DEFAULT_SHORT_ATTEMPT = 5;

const MANUAL_TYPES: readonly QuestionTypeCode[] = ['SHORT', 'CODE'];

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

export interface QueuePaper {
  paperId: string;
  title: string;
  kind: PaperKind;
  streamName: string;
  /** Answers still to mark across every student's attempt at this paper. */
  pending: number;
  /** Answers that have a mark. */
  checked: number;
  /** Attempts waiting on this paper. */
  students: number;
  /** Most recent submission, so the queue sorts by what is freshest. */
  lastSubmittedAt: Date | null;
}

/**
 * Every paper with manual answers waiting (spec §12.3).
 *
 * One row per paper rather than per attempt: a teacher marks "Unit Test 2,
 * Q7.3" across a class, not "Aarav's paper" end to end.
 */
export async function checkingQueue(): Promise<QueuePaper[]> {
  const pendingAttempts = await prisma.attempt.findMany({
    where: {status: AttemptStatus.SUBMITTED, manualPending: true, isPreview: false},
    select: {
      id: true,
      submittedAt: true,
      paper: {select: {id: true, title: true, kind: true, stream: {select: {name: true}}}},
    },
  });

  if (pendingAttempts.length === 0) return [];

  const counts = await prisma.response.groupBy({
    by: ['attemptId'],
    where: {
      attemptId: {in: pendingAttempts.map((attempt) => attempt.id)},
      question: {type: {in: ['SHORT', 'CODE']}},
    },
    _count: {_all: true},
  });

  const checkedCounts = await prisma.response.groupBy({
    by: ['attemptId'],
    where: {
      attemptId: {in: pendingAttempts.map((attempt) => attempt.id)},
      question: {type: {in: ['SHORT', 'CODE']}},
      checkedAt: {not: null},
    },
    _count: {_all: true},
  });

  const total = new Map(counts.map((row) => [row.attemptId, row._count._all]));
  const done = new Map(checkedCounts.map((row) => [row.attemptId, row._count._all]));

  const byPaper = new Map<string, QueuePaper>();
  for (const attempt of pendingAttempts) {
    const row = byPaper.get(attempt.paper.id) ?? {
      paperId: attempt.paper.id,
      title: attempt.paper.title,
      kind: attempt.paper.kind,
      streamName: attempt.paper.stream.name,
      pending: 0,
      checked: 0,
      students: 0,
      lastSubmittedAt: null,
    };

    const checked = done.get(attempt.id) ?? 0;
    row.checked += checked;
    row.pending += (total.get(attempt.id) ?? 0) - checked;
    row.students += 1;
    if (
      !row.lastSubmittedAt ||
      (attempt.submittedAt && attempt.submittedAt > row.lastSubmittedAt)
    ) {
      row.lastSubmittedAt = attempt.submittedAt;
    }

    byPaper.set(attempt.paper.id, row);
  }

  return [...byPaper.values()]
    .filter((row) => row.pending > 0)
    .sort((a, b) => (b.lastSubmittedAt?.getTime() ?? 0) - (a.lastSubmittedAt?.getTime() ?? 0));
}

export interface QueueQuestion {
  questionId: string;
  /** "Q7.3", "Q8A HTML" — what the left-hand list shows. */
  label: string;
  section: SectionCode;
  marks: number;
  remaining: number;
  total: number;
}

/**
 * The questions in one paper, with how many answers each has left.
 *
 * A paper's Q7 is eight questions and each has one answer per student, so
 * "Q7.3 · 12 left" is twelve students' answers to the same question — which
 * is the unit of work a teacher actually picks up.
 */
export async function questionsToCheck(paperId: string): Promise<QueueQuestion[]> {
  const exists = await prisma.paper.findUnique({
    where: {id: paperId},
    select: {id: true, itemList: true},
  });
  if (!exists) return [];
  // Packed (generated paper, D-117) or rows.
  const paper = {items: await itemsOfPaper(exists)};

  const questions = await prisma.question.findMany({
    where: {id: {in: paper.items.map((item) => item.questionId)}, type: {in: ['SHORT', 'CODE']}},
    select: {id: true, type: true, marks: true, codeLanguage: true},
  });
  const manual = new Map(questions.map((question) => [question.id, question]));

  // Rows and packed papers alike (v2 §7).
  const responses = await paperAnswers(paperId, [...manual.keys()]);

  // "1 left" has to mean one answer somebody must read. A sixth Q7 answer,
  // or the weaker of two Q8 options, needs no mark however it was written
  // (spec §9.2), so it is not left — it is done.
  const countsFor = await countsPerAttempt(
    paperId,
    responses.map((response) => response.attemptId),
  );

  const counts = new Map<string, {total: number; checked: number}>();
  for (const response of responses) {
    if (!countsFor.get(`${response.attemptId}:${response.questionId}`)) continue;
    const entry = counts.get(response.questionId) ?? {total: 0, checked: 0};
    entry.total += 1;
    if (response.checkedAt) entry.checked += 1;
    counts.set(response.questionId, entry);
  }

  // Numbered within their own section, the way the paper prints them: Q7.1
  // to Q7.8, and Q8A's two OR options as option 1 and option 2 — which have
  // the same language and would otherwise be two identical rows.
  const positions = new Map<string, number>();
  const seen = new Map<string, number>();
  for (const item of paper.items) {
    const next = (seen.get(item.section) ?? 0) + 1;
    seen.set(item.section, next);
    positions.set(item.questionId, next);
  }

  return paper.items
    .filter((item) => manual.has(item.questionId))
    .map((item) => {
      const question = manual.get(item.questionId)!;
      const entry = counts.get(item.questionId) ?? {total: 0, checked: 0};
      const section = item.section as SectionCode;
      const position = positions.get(item.questionId) ?? item.position;

      return {
        questionId: item.questionId,
        label:
          section === 'Q7'
            ? `Q7.${position}`
            : `${section} ${question.codeLanguage ?? ''} · ${position}`.replace(/\s+/g, ' ').trim(),
        section,
        marks: question.marks,
        remaining: entry.total - entry.checked,
        total: entry.total,
      };
    });
}

// ---------------------------------------------------------------------------
// One answer
// ---------------------------------------------------------------------------

export interface AnswerToCheck {
  attemptId: string;
  questionId: string;
  /** "Answer 13 of 24" — position among this question's answers. */
  index: number;
  count: number;
  /** Null while names are hidden, which is the default (spec §12.3). */
  studentName: string | null;
  answer: string;
  /** Seconds the student spent on it, from the exam screen (spec §10.2). */
  timeSpentS: number;
  marksAwarded: number | null;
  remark: string | null;
  /** False when Q7's five-of-eight or Q8's better-of-two leaves it out. */
  counts: boolean;
  isCode: boolean;
  codeLanguage: string | null;
  /** Which OR option this is, for Q8 (spec §2.1). */
  orOption: number | null;
  /** Keyword matches against the marking points — a hint, never a mark. */
  hints: {text: string; found: boolean}[];
}

export interface CheckingQuestion {
  questionId: string;
  label: string;
  section: SectionCode;
  body: string;
  marks: number;
  chapterName: string;
  modelAnswer: string | null;
  markingPoints: string[];
  isCode: boolean;
}

export interface CheckingView {
  paperId: string;
  paperTitle: string;
  question: CheckingQuestion;
  questions: QueueQuestion[];
  answer: AnswerToCheck | null;
  /** Set when somebody else has the next answer open. */
  lockedBy: LockHolder | null;
  checked: number;
  total: number;
}

/**
 * Everything the checking screen draws, for one question and one answer.
 *
 * `after` moves to the next unchecked answer past a given attempt, which is
 * what Save-and-next sends. Without it the screen opens on the first one that
 * nobody else has locked.
 */
export async function checkingView(
  user: CurrentUser,
  paperId: string,
  questionId: string,
  options: {after?: string; includeChecked?: boolean} = {},
): Promise<CheckingView | null> {
  const paper = await prisma.paper.findUnique({
    where: {id: paperId},
    select: {id: true, title: true, itemList: true},
  });
  if (!paper) return null;

  const item = (await itemsOfPaper(paper)).find((entry) => entry.questionId === questionId);
  if (!item) return null;

  const question = await prisma.question.findUnique({
    where: {id: questionId},
    select: {
      id: true,
      type: true,
      body: true,
      marks: true,
      modelAnswer: true,
      markingPoints: true,
      codeLanguage: true,
      concept: {select: {topic: {select: {chapter: {select: {name: true}}}}}},
    },
  });
  if (!question || !MANUAL_TYPES.includes(question.type)) return null;

  const questions = await questionsToCheck(paperId);
  const label = questions.find((entry) => entry.questionId === questionId)?.label ?? item.section;

  // Rows and packed papers alike (v2 §7), so a finished paper can be re-checked.
  const responses = await paperAnswers(paperId, [questionId]);

  const checked = responses.filter((response) => response.checkedAt !== null).length;

  // Which of these actually count, per attempt (spec §9.2).
  const counts = await countsPerAttempt(
    paperId,
    responses.map((response) => response.attemptId),
  );

  const locks = await heldLocks(
    responses.map((response) => ({attemptId: response.attemptId, questionId})),
  );
  const me = holderFor(user);

  const startAt = options.after
    ? responses.findIndex((response) => response.attemptId === options.after) + 1
    : 0;

  let chosen: (typeof responses)[number] | null = null;
  let lockedBy: LockHolder | null = null;

  for (let step = 0; step < responses.length; step += 1) {
    const response = responses[(startAt + step) % responses.length]!;
    if (response.checkedAt && !options.includeChecked) continue;
    // An answer that cannot count needs no marks, so the queue skips it.
    if (!counts.get(`${response.attemptId}:${questionId}`)) continue;

    const held = locks.get(`${response.attemptId}:${questionId}`);
    if (held && held.facultyId !== me.facultyId) {
      lockedBy ??= held;
      continue;
    }

    const taken = await takeLock(response.attemptId, questionId, me);
    if (!taken.ok) {
      lockedBy ??= taken.heldBy;
      continue;
    }

    chosen = response;
    break;
  }

  const hidden = true;
  const studentNames = chosen
    ? await prisma.studentProfile.findMany({
        where: {userId: chosen.attempt.userId},
        select: {userId: true, fullName: true},
      })
    : [];

  return {
    paperId: paper.id,
    paperTitle: paper.title,
    question: {
      questionId: question.id,
      label,
      section: item.section as SectionCode,
      body: question.body,
      marks: question.marks,
      chapterName: question.concept.topic.chapter.name,
      modelAnswer: question.modelAnswer,
      markingPoints: question.markingPoints,
      isCode: question.type === 'CODE',
    },
    questions,
    answer: chosen
      ? {
          attemptId: chosen.attemptId,
          questionId,
          index: responses.indexOf(chosen) + 1,
          count: responses.length,
          studentName: hidden
            ? null
            : (studentNames.find((row) => row.userId === chosen!.attempt.userId)?.fullName ?? null),
          answer: typeof chosen.answer === 'string' ? chosen.answer : '',
          timeSpentS: chosen.timeSpentS,
          marksAwarded: chosen.marksAwarded,
          remark: chosen.remark,
          counts: true,
          isCode: question.type === 'CODE',
          codeLanguage: question.codeLanguage,
          orOption: item.orGroup === null ? null : item.position,
          hints: keywordHints(
            question.markingPoints,
            typeof chosen.answer === 'string' ? chosen.answer : '',
          ),
        }
      : null,
    lockedBy,
    checked,
    total: responses.length,
  };
}

/**
 * Keyword hints, and nothing more (spec §12.3).
 *
 * A marking point reads "Correct definition of SEO — 1". This looks for its
 * longer words in what the student wrote and says which it found. It is a
 * reading aid for a teacher going through twenty-four answers, not a mark:
 * the screen says so beside the chips, and nothing here ever writes one.
 */
export function keywordHints(
  markingPoints: readonly string[],
  answer: string,
): {text: string; found: boolean}[] {
  const haystack = answer.toLowerCase();

  return markingPoints.map((point) => {
    const words = point
      .replace(/—.*$/, '')
      .toLowerCase()
      .split(/[^a-z0-9<>/+.]+/)
      .filter((word) => word.length > 3 && !STOP_WORDS.has(word));

    const hits = words.filter((word) => haystack.includes(word)).length;
    return {
      text: point.replace(/\s*—.*$/, ''),
      // Half the significant words is a hint that this point is probably
      // there. It is deliberately loose: a false "found" a teacher corrects
      // costs nothing, and a missed one would have them hunting.
      found: words.length > 0 && hits * 2 >= words.length,
    };
  });
}

const STOP_WORDS = new Set([
  'any',
  'each',
  'with',
  'that',
  'this',
  'from',
  'into',
  'what',
  'write',
  'correct',
  'valid',
  'mention',
  'explain',
  'marks',
  'mark',
  'half',
  'both',
]);

function holderFor(user: CurrentUser): LockHolder {
  return {facultyId: user.id, name: user.faculty?.name ?? user.name};
}

/** `${attemptId}:${questionId}` → does this answer count toward the total? */
async function countsPerAttempt(
  paperId: string,
  attemptIds: readonly string[],
): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  if (attemptIds.length === 0) return out;

  const rules = await scoringRules();
  const shortAttempt = await shortAttemptFor(paperId);

  for (const attemptId of new Set(attemptIds)) {
    const responses = await manualResponsesFor(attemptId);
    const total = manualTotal(responses, shortAttempt, rules);

    // `needsMark`, not `counted`. An unmarked Q8 option whose sibling has a
    // mark is not in `counted` — "the better of the two" has provisionally
    // picked the marked one — but it is exactly the answer somebody still
    // has to read, and asking `counted` skips it forever.
    const wanted = new Set([...total.needsMark, ...total.counted]);
    for (const response of responses) {
      out.set(`${attemptId}:${response.questionId}`, wanted.has(response.questionId));
    }
  }

  return out;
}

/** Every manual answer on one attempt, in the shape `manualTotal` wants. */
export async function manualResponsesFor(attemptId: string): Promise<ManualResponse[]> {
  const attempt = await prisma.attempt.findUnique({
    where: {id: attemptId},
    select: {id: true, answers: true, paperId: true},
  });
  if (!attempt) return [];

  const manualItems = (await itemsOfPaper({id: attempt.paperId})).filter(
    (item) => item.section === 'Q7' || item.section.startsWith('Q8'),
  );
  if (manualItems.length === 0) return [];

  // Packed or not (v2 §7): a finished paper's answers may live on the attempt.
  const manualIds = new Set(manualItems.map((item) => item.questionId));
  const responses = (await responsesOf(attempt)).filter((row) => manualIds.has(row.questionId));
  const byId = new Map(responses.map((response) => [response.questionId, response]));

  return manualItems.map((item) => {
    const response = byId.get(item.questionId);
    const answer = response?.answer;
    return {
      questionId: item.questionId,
      section: item.section,
      position: item.position,
      attempted: typeof answer === 'string' && answer.trim().length > 0,
      checked: response?.checkedAt != null,
      marksAwarded: response?.marksAwarded ?? null,
    };
  });
}

/** Q7's "attempt any five" for this paper, from its subject's blueprint. */
export async function shortAttemptFor(paperId: string): Promise<number> {
  const paper = await prisma.paper.findUnique({
    where: {id: paperId},
    select: {streamId: true},
  });
  if (!paper) return DEFAULT_SHORT_ATTEMPT;

  const blueprint = await prisma.blueprint.findFirst({
    where: {subject: {courseId: paper.streamId}, version: {status: 'ACTIVE'}},
    select: {data: true},
  });

  const sections = (blueprint?.data as {sections?: {code: string; attempt?: number}[]} | null)
    ?.sections;
  const short = sections?.find((section) => section.code === 'Q7');
  return short?.attempt ?? DEFAULT_SHORT_ATTEMPT;
}

// ---------------------------------------------------------------------------
// Saving a mark
// ---------------------------------------------------------------------------

export type SaveMarkOutcome =
  | {ok: true; attemptFinished: boolean; scoreTotal: number | null}
  | {ok: false; reason: 'gone' | 'locked' | 'invalid'};

/**
 * Records one mark and, if that was the last one the paper was waiting on,
 * releases the student's total (spec §9.3).
 *
 * The total is recomputed from every manual answer rather than added to,
 * because Q7's five-of-eight and Q8's better-of-two can change which answers
 * count each time a mark lands.
 */
export async function saveMark(
  user: CurrentUser,
  input: {attemptId: string; questionId: string; marks: number; remark?: string},
): Promise<SaveMarkOutcome> {
  const response = await prisma.response.findUnique({
    where: {attemptId_questionId: {attemptId: input.attemptId, questionId: input.questionId}},
    select: {
      marksAwarded: true,
      remark: true,
      attempt: {select: {id: true, userId: true, paperId: true, status: true}},
      question: {select: {marks: true, type: true, conceptId: true}},
    },
  });
  if (!response || response.attempt.status !== AttemptStatus.SUBMITTED) {
    return {ok: false, reason: 'gone'};
  }

  // Half marks, and never more than the question is worth (spec §9.2).
  const marks = Math.round(input.marks * 2) / 2;
  if (!Number.isFinite(marks) || marks < 0 || marks > response.question.marks) {
    return {ok: false, reason: 'invalid'};
  }

  const holder = holderFor(user);
  const lock = await takeLock(input.attemptId, input.questionId, holder);
  if (!lock.ok) return {ok: false, reason: 'locked'};

  const before = {marksAwarded: response.marksAwarded, remark: response.remark};

  await prisma.response.update({
    where: {attemptId_questionId: {attemptId: input.attemptId, questionId: input.questionId}},
    data: {
      marksAwarded: marks,
      remark: input.remark?.trim() || null,
      checkedById: user.id,
      checkedAt: new Date(),
    },
  });

  await audit({
    actorId: user.id,
    action: 'checking.mark',
    entity: 'Response',
    entityId: `${input.attemptId}:${input.questionId}`,
    before,
    after: {marksAwarded: marks, remark: input.remark?.trim() || null},
  });

  // Q7 and Q8 reach the question-type chart only here: nothing else knows
  // their marks until a teacher gives them (D-69).
  await rollUpManualMark({
    userId: response.attempt.userId,
    conceptId: response.question.conceptId,
    type: response.question.type,
    questionMarks: response.question.marks,
    previousMarks: response.marksAwarded,
    marks,
  });

  const finished = await refreshAttemptTotal(response.attempt.id, response.attempt.userId);
  await releaseLock(input.attemptId, input.questionId);

  return {ok: true, attemptFinished: finished.finished, scoreTotal: finished.scoreTotal};
}

/**
 * Recomputes an attempt's manual marks and, when nothing is left to mark,
 * releases the total and tells the student (spec §9.3).
 */
export async function refreshAttemptTotal(
  attemptId: string,
  userId: string,
): Promise<{finished: boolean; scoreTotal: number | null}> {
  const [attempt, rules] = await Promise.all([
    prisma.attempt.findUnique({
      where: {id: attemptId},
      select: {id: true, scoreAuto: true, manualPending: true, paperId: true},
    }),
    scoringRules(),
  ]);
  if (!attempt) return {finished: false, scoreTotal: null};

  const responses = await manualResponsesFor(attemptId);
  const total = manualTotal(responses, await shortAttemptFor(attempt.paperId), rules);

  const scoreTotal = total.pending ? null : (attempt.scoreAuto ?? 0) + total.marks;

  await prisma.attempt.update({
    where: {id: attemptId},
    data: {
      scoreManual: total.marks,
      scoreTotal,
      manualPending: total.pending,
    },
  });

  // Nothing left to mark: fold the answers into the attempt (v2 §7).
  if (!total.pending) await packIfDone(attemptId);

  const justFinished = attempt.manualPending && !total.pending;
  if (justFinished) {
    await prisma.notification.create({
      data: {
        userId,
        kind: 'checking.done',
        text: 'Your Q7 and Q8 answers have been checked.',
        link: `/s/result/${attemptId}`,
      },
    });
  }

  return {finished: justFinished, scoreTotal};
}

// ---------------------------------------------------------------------------
// Re-checking
// ---------------------------------------------------------------------------

/**
 * Changing a mark that has already been given (spec §6, §9.3).
 *
 * Separate from `saveMark` because it is a different act: the student has
 * already been told a total, and changing it needs a reason on the record and
 * a word to them. The audit entry carries both.
 */
export async function recheck(
  user: CurrentUser,
  input: {attemptId: string; questionId: string; marks: number; reason: string},
): Promise<SaveMarkOutcome> {
  const reason = input.reason.trim();
  if (reason.length < 3) return {ok: false, reason: 'invalid'};

  // A finished paper's answers may be packed (v2 §7): put the rows back so
  // the mark can change; refreshing the total packs them again.
  await unpackAttempt(input.attemptId);

  const response = await prisma.response.findUnique({
    where: {attemptId_questionId: {attemptId: input.attemptId, questionId: input.questionId}},
    select: {
      marksAwarded: true,
      checkedAt: true,
      attempt: {select: {id: true, userId: true}},
      question: {select: {marks: true, type: true, conceptId: true}},
    },
  });
  if (!response || !response.checkedAt) return {ok: false, reason: 'gone'};

  const marks = Math.round(input.marks * 2) / 2;
  if (!Number.isFinite(marks) || marks < 0 || marks > response.question.marks) {
    return {ok: false, reason: 'invalid'};
  }

  await prisma.response.update({
    where: {attemptId_questionId: {attemptId: input.attemptId, questionId: input.questionId}},
    data: {marksAwarded: marks, checkedById: user.id, checkedAt: new Date()},
  });

  await audit({
    actorId: user.id,
    action: 'checking.recheck',
    entity: 'Response',
    entityId: `${input.attemptId}:${input.questionId}`,
    before: {marksAwarded: response.marksAwarded},
    // The reason lives in the audit row, which is the only place it cannot
    // be edited away later.
    after: {marksAwarded: marks, reason},
  });

  // A changed mark moves the roll-up by the difference, never by the whole
  // mark again (D-69).
  await rollUpManualMark({
    userId: response.attempt.userId,
    conceptId: response.question.conceptId,
    type: response.question.type,
    questionMarks: response.question.marks,
    previousMarks: response.marksAwarded,
    marks,
  });

  const after = await refreshAttemptTotal(response.attempt.id, response.attempt.userId);

  await prisma.notification.create({
    data: {
      userId: response.attempt.userId,
      kind: 'checking.recheck',
      text: `A mark on your paper was changed: ${reason}`,
      link: `/s/result/${input.attemptId}`,
    },
  });

  return {ok: true, attemptFinished: after.finished, scoreTotal: after.scoreTotal};
}
