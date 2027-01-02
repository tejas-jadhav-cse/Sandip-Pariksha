import {LiveState, type PaperKind, PubStatus} from '@prisma/client';
import {audit} from '../audit';
import type {CurrentUser} from '../auth/current-user';
import {prisma} from '../prisma';
import {generateExamCode} from './code';
import {type EditRefusal, editRefusal} from './list';

/**
 * Creating, changing and listing live exams (spec §12.3, §15).
 *
 * A live exam is a scheduled paper plus the rules it runs under. Everything
 * that happens once it starts belongs to the realtime server; this file is
 * what a teacher sets up beforehand and what they see in the list.
 *
 * The paper is a FIXED one: generated once from the question bank (D-171) and
 * then the same for everyone. Not a student's own draw — every student in the
 * hall must sit the same questions, or the paper is not an exam.
 */

/** The live-exam rules a teacher can set (spec §7 `LiveExam.rules`). */
export interface LiveRules {
  warningLimit: number;
  autoSubmitOnLimit: boolean;
  shuffle: boolean;
  lockdownRequired: boolean;
  /** Let students read the answers afterwards, once the teacher releases. */
  releaseAnswers: boolean;
  /** Show Q7/Q8 marks to students as soon as they are checked. */
  releaseQ7Q8: boolean;
}

export const DEFAULT_LIVE_RULES: LiveRules = {
  warningLimit: 3,
  autoSubmitOnLimit: true,
  shuffle: true,
  // Phase 2 (spec §11): there is no Safe Exam Browser check yet, so offering
  // it as an on switch would promise something nothing enforces.
  lockdownRequired: false,
  releaseAnswers: false,
  releaseQ7Q8: true,
};

export const WARNING_LIMIT_MIN = 1;
export const WARNING_LIMIT_MAX = 10;
export const DURATION_MIN = 5;
export const DURATION_MAX = 600;

export function liveRules(value: unknown): LiveRules {
  const raw = (value ?? {}) as Partial<LiveRules>;
  const limit = Number(raw.warningLimit);

  return {
    warningLimit: Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 3,
    autoSubmitOnLimit: raw.autoSubmitOnLimit !== false,
    shuffle: raw.shuffle !== false,
    lockdownRequired: raw.lockdownRequired === true,
    releaseAnswers: raw.releaseAnswers === true,
    releaseQ7Q8: raw.releaseQ7Q8 !== false,
  };
}

/**
 * This exam's own duration, when the teacher set one (stored with the rules).
 *
 * Kept on the exam rather than written onto the paper: the paper may be a
 * model paper students practise with, or the paper of another live exam, and
 * giving this hall ninety minutes must not change theirs.
 */
export function durationOverride(rules: unknown): number | null {
  const value = Number((rules as {durationMin?: unknown} | null)?.durationMin);
  return Number.isInteger(value) && value >= DURATION_MIN && value <= DURATION_MAX ? value : null;
}

/** What the exam actually runs for: its own duration, else the paper's. */
export function liveDuration(rules: unknown, paperDurationMin: number | null): number | null {
  return durationOverride(rules) ?? paperDurationMin;
}

export interface LiveExamInput {
  title: string;
  paperId: string;
  batchIds: string[];
  scheduledAt: Date;
  /** Overrides the paper's own duration for this exam when set. */
  durationMin?: number;
  rules?: Partial<LiveRules>;
}

/** Kept for callers that named it for creating only. */
export type CreateLiveExamInput = LiveExamInput;

export type LiveInputRefusal = 'no-paper' | 'no-batches' | 'personal-paper' | 'wrong-stream';

export type CreateOutcome = {ok: true; id: string; code: string} | {ok: false; reason: LiveInputRefusal};

/**
 * The paper and batches a live exam is built on, checked: a fixed paper that
 * is nobody's in particular, and batches of the paper's own course — a
 * Commerce batch cannot sit a Science paper.
 */
async function checkInput(
  input: LiveExamInput,
): Promise<{ok: true; paper: {id: string; durationMin: number | null}} | {ok: false; reason: LiveInputRefusal}> {
  const paper = await prisma.paper.findUnique({
    where: {id: input.paperId},
    select: {id: true, forUserId: true, durationMin: true, streamId: true},
  });
  if (!paper) return {ok: false, reason: 'no-paper'};

  // A generated mock belongs to one student and is a different draw for each
  // of them. A hall full of people must sit the same questions.
  if (paper.forUserId !== null) return {ok: false, reason: 'personal-paper'};
  if (input.batchIds.length === 0) return {ok: false, reason: 'no-batches'};

  const batches = await prisma.batch.findMany({
    where: {id: {in: input.batchIds}},
    select: {streamId: true},
  });
  if (batches.length !== new Set(input.batchIds).size) return {ok: false, reason: 'no-batches'};
  if (batches.some((batch) => batch.streamId !== paper.streamId)) {
    return {ok: false, reason: 'wrong-stream'};
  }

  return {ok: true, paper};
}

/** The rules JSON as stored: the rules, plus this exam's own duration if any. */
function storedRules(
  input: LiveExamInput,
  paperDurationMin: number | null,
): LiveRules & {durationMin?: number} {
  const rules = liveRules({...DEFAULT_LIVE_RULES, ...input.rules});
  return input.durationMin && input.durationMin !== paperDurationMin
    ? {...rules, durationMin: input.durationMin}
    : rules;
}

/**
 * Schedules a live exam and gives it its code.
 *
 * The code is retried on collision rather than checked first: `code` is
 * unique in the database, and two teachers creating an exam in the same
 * second is exactly when a check-then-insert would both pass.
 */
export async function createLiveExam(
  user: CurrentUser,
  input: LiveExamInput,
): Promise<CreateOutcome> {
  const checked = await checkInput(input);
  if (!checked.ok) return checked;
  const {paper} = checked;

  const rules = storedRules(input, paper.durationMin);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateExamCode();
    try {
      const exam = await prisma.liveExam.create({
        data: {
          paperId: paper.id,
          code,
          title: input.title.trim(),
          batchIds: input.batchIds,
          scheduledAt: input.scheduledAt,
          state: LiveState.SCHEDULED,
          rules: rules as never,
          createdById: user.id,
        },
        select: {id: true, code: true},
      });

      await audit({
        actorId: user.id,
        action: 'live.create',
        entity: 'LiveExam',
        entityId: exam.id,
        after: {
          code: exam.code,
          paperId: paper.id,
          batchIds: input.batchIds,
          scheduledAt: input.scheduledAt.toISOString(),
          rules: {...rules},
        },
      });

      return {ok: true, id: exam.id, code: exam.code};
    } catch (error) {
      // A duplicate code is the only error worth retrying; anything else is
      // a real failure and should surface.
      if (!isUniqueViolation(error)) throw error;
    }
  }

  throw new Error('Could not allocate a unique exam code');
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as {code: unknown}).code === 'P2002'
  );
}

// ---------------------------------------------------------------------------
// Changing one before it runs
// ---------------------------------------------------------------------------

export type ChangeOutcome =
  | {ok: true; id: string}
  | {ok: false; reason: LiveInputRefusal | EditRefusal | 'not-found'};

/** The state an edit or a delete is judged on, read fresh. */
async function changeable(
  id: string,
): Promise<
  | {ok: true; exam: {id: string; state: LiveState; code: string; title: string; paperId: string; batchIds: string[]; scheduledAt: Date; rules: unknown}}
  | {ok: false; reason: EditRefusal | 'not-found'}
> {
  const exam = await prisma.liveExam.findUnique({
    where: {id},
    select: {
      id: true,
      state: true,
      code: true,
      title: true,
      paperId: true,
      batchIds: true,
      scheduledAt: true,
      rules: true,
      _count: {select: {attempts: true}},
    },
  });
  if (!exam) return {ok: false, reason: 'not-found'};

  // Somebody's paper exists: whatever the state says, it has run.
  if (exam._count.attempts > 0) return {ok: false, reason: 'running'};

  const seen = await prisma.liveParticipant.aggregate({
    where: {liveExamId: id},
    _max: {lastSeenAt: true},
  });
  const refusal = editRefusal(exam.state, seen._max.lastSeenAt, new Date());
  if (refusal) return {ok: false, reason: refusal};

  const {_count: _attempts, ...rest} = exam;
  return {ok: true, exam: rest};
}

/**
 * Edits or reschedules an exam that has not started (spec §12.3).
 *
 * An empty lobby goes back to Scheduled and forgets who once stood in it, so
 * the next arrival opens it afresh on the new day. Audited with the before
 * and after.
 */
export async function updateLiveExam(
  user: CurrentUser,
  id: string,
  input: LiveExamInput,
): Promise<ChangeOutcome> {
  const current = await changeable(id);
  if (!current.ok) return current;

  const checked = await checkInput(input);
  if (!checked.ok) return checked;
  const rules = storedRules(input, checked.paper.durationMin);

  const wasLobby = current.exam.state === LiveState.LOBBY;
  await prisma.$transaction([
    ...(wasLobby ? [prisma.liveParticipant.deleteMany({where: {liveExamId: id}})] : []),
    prisma.liveExam.update({
      where: {id},
      data: {
        title: input.title.trim(),
        paperId: checked.paper.id,
        batchIds: input.batchIds,
        scheduledAt: input.scheduledAt,
        rules: rules as never,
        ...(wasLobby ? {state: LiveState.SCHEDULED} : {}),
      },
    }),
  ]);

  await audit({
    actorId: user.id,
    action: 'live.update',
    entity: 'LiveExam',
    entityId: id,
    before: {
      title: current.exam.title,
      paperId: current.exam.paperId,
      batchIds: current.exam.batchIds,
      scheduledAt: current.exam.scheduledAt.toISOString(),
      state: current.exam.state,
      rules: current.exam.rules as never,
    },
    after: {
      title: input.title.trim(),
      paperId: checked.paper.id,
      batchIds: input.batchIds,
      scheduledAt: input.scheduledAt.toISOString(),
      state: wasLobby ? LiveState.SCHEDULED : current.exam.state,
      rules: {...rules},
    },
  });

  return {ok: true, id};
}

/**
 * Deletes an exam that never ran. The paper stays: it is the bank's, and
 * often another exam's. Audited, with what was deleted.
 */
export async function deleteLiveExam(user: CurrentUser, id: string): Promise<ChangeOutcome> {
  const current = await changeable(id);
  if (!current.ok) return current;

  await prisma.$transaction([
    prisma.liveParticipant.deleteMany({where: {liveExamId: id}}),
    prisma.liveExam.delete({where: {id}}),
  ]);

  await audit({
    actorId: user.id,
    action: 'live.delete',
    entity: 'LiveExam',
    entityId: id,
    before: {
      code: current.exam.code,
      title: current.exam.title,
      paperId: current.exam.paperId,
      batchIds: current.exam.batchIds,
      scheduledAt: current.exam.scheduledAt.toISOString(),
      state: current.exam.state,
    },
  });

  return {ok: true, id};
}

/** What the edit form and "Duplicate" start from. */
export interface LiveExamDraft {
  id: string;
  state: LiveState;
  title: string;
  paperId: string;
  batchIds: string[];
  scheduledAt: Date;
  durationMin: number | null;
  rules: LiveRules;
  /** Why it cannot be edited, if it cannot. */
  refusal: EditRefusal | null;
}

export async function liveExamDraft(id: string): Promise<LiveExamDraft | null> {
  const exam = await prisma.liveExam.findUnique({
    where: {id},
    select: {
      id: true,
      state: true,
      title: true,
      paperId: true,
      batchIds: true,
      scheduledAt: true,
      rules: true,
      paper: {select: {durationMin: true}},
      _count: {select: {attempts: true}},
    },
  });
  if (!exam) return null;

  const seen = await prisma.liveParticipant.aggregate({
    where: {liveExamId: id},
    _max: {lastSeenAt: true},
  });

  return {
    id: exam.id,
    state: exam.state,
    title: exam.title,
    paperId: exam.paperId,
    batchIds: exam.batchIds,
    scheduledAt: exam.scheduledAt,
    durationMin: liveDuration(exam.rules, exam.paper.durationMin),
    rules: liveRules(exam.rules),
    refusal:
      exam._count.attempts > 0
        ? 'running'
        : editRefusal(exam.state, seen._max.lastSeenAt, new Date()),
  };
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

export interface LiveExamRow {
  id: string;
  code: string;
  title: string;
  state: LiveState;
  scheduledAt: Date;
  startedAt: Date | null;
  deadlineAt: Date | null;
  endedAt: Date | null;
  paperTitle: string;
  streamName: string;
  totalMarks: number;
  durationMin: number | null;
  batches: {id: string; name: string}[];
  /** How many students are allowed in, from the batches. */
  allowed: number;
  present: number;
  /** When the first student came in, which is what opened the lobby. */
  lobbySince: Date | null;
  /** The last time anybody in it was heard from. */
  lastSeenAt: Date | null;
  /** Papers written: an exam with any cannot be edited or deleted. */
  attempts: number;
}

export async function listLiveExams(): Promise<LiveExamRow[]> {
  const exams = await prisma.liveExam.findMany({
    orderBy: [{scheduledAt: 'desc'}],
    take: 100,
    select: {
      id: true,
      code: true,
      title: true,
      state: true,
      scheduledAt: true,
      startedAt: true,
      deadlineAt: true,
      endedAt: true,
      batchIds: true,
      rules: true,
      paper: {
        select: {title: true, totalMarks: true, durationMin: true, stream: {select: {name: true}}},
      },
      _count: {select: {participants: true, attempts: true}},
    },
  });

  const batchIds = [...new Set(exams.flatMap((exam) => exam.batchIds))];
  const [batches, seen] = await Promise.all([
    prisma.batch.findMany({
      where: {id: {in: batchIds}},
      select: {id: true, name: true, _count: {select: {students: true}}},
    }),
    prisma.liveParticipant.groupBy({
      by: ['liveExamId'],
      where: {liveExamId: {in: exams.map((exam) => exam.id)}},
      _min: {joinedAt: true},
      _max: {lastSeenAt: true},
    }),
  ]);
  const byId = new Map(batches.map((batch) => [batch.id, batch]));
  const seenBy = new Map(seen.map((row) => [row.liveExamId, row]));

  return exams.map((exam) => ({
    id: exam.id,
    code: exam.code,
    title: exam.title,
    state: exam.state,
    scheduledAt: exam.scheduledAt,
    startedAt: exam.startedAt,
    deadlineAt: exam.deadlineAt,
    endedAt: exam.endedAt,
    paperTitle: exam.paper.title,
    streamName: exam.paper.stream.name,
    totalMarks: exam.paper.totalMarks,
    durationMin: liveDuration(exam.rules, exam.paper.durationMin),
    batches: exam.batchIds.flatMap((id) => {
      const batch = byId.get(id);
      return batch ? [{id: batch.id, name: batch.name}] : [];
    }),
    allowed: exam.batchIds.reduce((sum, id) => sum + (byId.get(id)?._count.students ?? 0), 0),
    present: exam._count.participants,
    lobbySince: seenBy.get(exam.id)?._min.joinedAt ?? null,
    lastSeenAt: seenBy.get(exam.id)?._max.lastSeenAt ?? null,
    attempts: exam._count.attempts,
  }));
}

/** The papers a live exam can be built on: fixed, and nobody's in particular. */
export interface PickablePaper {
  id: string;
  title: string;
  kind: PaperKind;
  streamId: string;
  streamName: string;
  totalMarks: number;
  durationMin: number | null;
  questions: number;
  /**
   * How many of its questions are already in the practice bank (D-62).
   *
   * A paper built from existing questions cannot have them taken back —
   * students may have met them in a mock already — so the screen warns
   * rather than refusing. A paper generated for a live exam reserves its
   * questions and this is zero.
   */
  alreadyPublic: number;
}

export async function pickablePapers(): Promise<PickablePaper[]> {
  const papers = await prisma.paper.findMany({
    where: {forUserId: null, status: PubStatus.PUBLISHED},
    orderBy: {createdAt: 'desc'},
    take: 100,
    select: {
      id: true,
      title: true,
      kind: true,
      totalMarks: true,
      durationMin: true,
      streamId: true,
      stream: {select: {name: true}},
      items: {select: {question: {select: {status: true}}}},
    },
  });

  return papers.map((paper) => ({
    id: paper.id,
    title: paper.title,
    kind: paper.kind,
    streamId: paper.streamId,
    streamName: paper.stream.name,
    totalMarks: paper.totalMarks,
    durationMin: paper.durationMin,
    questions: paper.items.length,
    alreadyPublic: paper.items.filter((item) => item.question.status === PubStatus.PUBLISHED)
      .length,
  }));
}
