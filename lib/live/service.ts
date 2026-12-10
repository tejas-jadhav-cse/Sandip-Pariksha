import {LiveState, type PaperKind, PubStatus} from '@prisma/client';
import {audit} from '../audit';
import type {CurrentUser} from '../auth/current-user';
import {prisma} from '../prisma';
import {generateExamCode} from './code';

/**
 * Creating and listing live exams (spec §12.3, §15).
 *
 * A live exam is a scheduled paper plus the rules it runs under. Everything
 * that happens once it starts belongs to the realtime server; this file is
 * what a teacher sets up beforehand and what they see in the list.
 *
 * The paper is a FIXED one — picked from the papers faculty have built, or
 * uploaded as a §13.3 workbook. Not a generated draw: every student in the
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

export interface CreateLiveExamInput {
  title: string;
  paperId: string;
  batchIds: string[];
  scheduledAt: Date;
  /** Overrides the paper's own duration when set. */
  durationMin?: number;
  rules?: Partial<LiveRules>;
}

export type CreateOutcome =
  | {ok: true; id: string; code: string}
  | {ok: false; reason: 'no-paper' | 'no-batches' | 'personal-paper'};

/**
 * Schedules a live exam and gives it its code.
 *
 * The code is retried on collision rather than checked first: `code` is
 * unique in the database, and two teachers creating an exam in the same
 * second is exactly when a check-then-insert would both pass.
 */
export async function createLiveExam(
  user: CurrentUser,
  input: CreateLiveExamInput,
): Promise<CreateOutcome> {
  const paper = await prisma.paper.findUnique({
    where: {id: input.paperId},
    select: {id: true, forUserId: true, durationMin: true, streamId: true},
  });
  if (!paper) return {ok: false, reason: 'no-paper'};

  // A generated mock belongs to one student and is a different draw for each
  // of them. A hall full of people must sit the same questions.
  if (paper.forUserId !== null) return {ok: false, reason: 'personal-paper'};
  if (input.batchIds.length === 0) return {ok: false, reason: 'no-batches'};

  const rules = liveRules({...DEFAULT_LIVE_RULES, ...input.rules});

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

      if (input.durationMin && input.durationMin !== paper.durationMin) {
        await prisma.paper.update({
          where: {id: paper.id},
          data: {durationMin: input.durationMin},
        });
      }

      await audit({
        actorId: user.id,
        action: 'live.create',
        entity: 'LiveExam',
        entityId: exam.id,
        after: {
          code: exam.code,
          paperId: paper.id,
          batchIds: input.batchIds,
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

export interface LiveExamRow {
  id: string;
  code: string;
  title: string;
  state: LiveState;
  scheduledAt: Date;
  startedAt: Date | null;
  endedAt: Date | null;
  paperTitle: string;
  streamName: string;
  totalMarks: number;
  durationMin: number | null;
  batches: {id: string; name: string}[];
  /** How many students are allowed in, from the batches. */
  allowed: number;
  present: number;
}

export async function listLiveExams(): Promise<LiveExamRow[]> {
  const exams = await prisma.liveExam.findMany({
    orderBy: [{scheduledAt: 'desc'}],
    take: 50,
    select: {
      id: true,
      code: true,
      title: true,
      state: true,
      scheduledAt: true,
      startedAt: true,
      endedAt: true,
      batchIds: true,
      paper: {
        select: {title: true, totalMarks: true, durationMin: true, stream: {select: {name: true}}},
      },
      _count: {select: {participants: true}},
    },
  });

  const batchIds = [...new Set(exams.flatMap((exam) => exam.batchIds))];
  const batches = await prisma.batch.findMany({
    where: {id: {in: batchIds}},
    select: {id: true, name: true, _count: {select: {students: true}}},
  });
  const byId = new Map(batches.map((batch) => [batch.id, batch]));

  return exams.map((exam) => ({
    id: exam.id,
    code: exam.code,
    title: exam.title,
    state: exam.state,
    scheduledAt: exam.scheduledAt,
    startedAt: exam.startedAt,
    endedAt: exam.endedAt,
    paperTitle: exam.paper.title,
    streamName: exam.paper.stream.name,
    totalMarks: exam.paper.totalMarks,
    durationMin: exam.paper.durationMin,
    batches: exam.batchIds.flatMap((id) => {
      const batch = byId.get(id);
      return batch ? [{id: batch.id, name: batch.name}] : [];
    }),
    allowed: exam.batchIds.reduce((sum, id) => sum + (byId.get(id)?._count.students ?? 0), 0),
    present: exam._count.participants,
  }));
}

/** The papers a live exam can be built on: fixed, and nobody's in particular. */
export interface PickablePaper {
  id: string;
  title: string;
  kind: PaperKind;
  streamName: string;
  totalMarks: number;
  durationMin: number | null;
  /**
   * How many of its questions are already in the practice bank (D-62).
   *
   * A paper built from existing questions cannot have them taken back —
   * students may have met them in a mock already — so the screen warns
   * rather than refusing. An uploaded paper reserves its own questions and
   * this is zero.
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
      stream: {select: {name: true}},
      items: {select: {question: {select: {status: true}}}},
    },
  });

  return papers.map((paper) => ({
    id: paper.id,
    title: paper.title,
    kind: paper.kind,
    streamName: paper.stream.name,
    totalMarks: paper.totalMarks,
    durationMin: paper.durationMin,
    alreadyPublic: paper.items.filter((item) => item.question.status === PubStatus.PUBLISHED)
      .length,
  }));
}
