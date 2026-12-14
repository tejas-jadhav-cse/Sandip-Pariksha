import {AttemptStatus, LiveState, Prisma, type Response as ResponseRow} from '@prisma/client';
import {prisma} from '../prisma';

/**
 * Packing a finished attempt's answers into one JSON column (v2 §7).
 *
 * While a paper is being written, every answer is its own `Response` row:
 * autosave, resume after a crash and the checking queue all work on rows,
 * and nothing about that changes. Once the attempt is submitted AND fully
 * scored, the rows are only ever read, and a hundred small rows per paper
 * (with their index entries) cost several times what one JSON value does.
 * So they are folded into `Attempt.answers` and deleted, in one transaction.
 *
 * When:
 * - a mock, custom, model, PYQ or series paper — as soon as nothing waits for
 *   a teacher (`manualPending = false`);
 * - a live exam — only once the exam has ENDED and every paper in it is
 *   checked, because M8's checking works on the rows of the whole hall.
 *
 * Readers go through `responsesOf`, which returns the same shape from either
 * place, so the result page, review and analytics do not care.
 * A re-check unpacks first (`unpackAttempt`) and the attempt is packed again
 * when the total is refreshed.
 */

/** One answer, in the packed form. Short keys: there are ~100 per paper. */
export interface PackedAnswer {
  q: string;
  a: Prisma.JsonValue | null;
  c: boolean | null;
  m: number | null;
  t: number;
  v?: true;
  r?: true;
  by?: string;
  at?: string;
  rm?: string;
}

export function toPacked(row: ResponseRow): PackedAnswer {
  return {
    q: row.questionId,
    a: row.answer ?? null,
    c: row.isCorrect,
    m: row.marksAwarded,
    t: row.timeSpentS,
    ...(row.visited ? {v: true as const} : {}),
    ...(row.markedReview ? {r: true as const} : {}),
    ...(row.checkedById ? {by: row.checkedById} : {}),
    ...(row.checkedAt ? {at: row.checkedAt.toISOString()} : {}),
    ...(row.remark ? {rm: row.remark} : {}),
  };
}

export function fromPacked(attemptId: string, packed: PackedAnswer): ResponseRow {
  return {
    attemptId,
    questionId: packed.q,
    answer: packed.a,
    isCorrect: packed.c,
    marksAwarded: packed.m,
    timeSpentS: packed.t,
    visited: packed.v === true,
    markedReview: packed.r === true,
    checkedById: packed.by ?? null,
    checkedAt: packed.at ? new Date(packed.at) : null,
    remark: packed.rm ?? null,
  } as ResponseRow;
}

export function readPacked(value: Prisma.JsonValue | null | undefined): PackedAnswer[] | null {
  return Array.isArray(value) ? (value as unknown as PackedAnswer[]) : null;
}

/** The answers of one attempt, packed or not, as `Response` rows. */
export async function responsesOf(attempt: {
  id: string;
  answers?: Prisma.JsonValue | null;
}): Promise<ResponseRow[]> {
  const packed = readPacked(attempt.answers);
  if (packed) return packed.map((entry) => fromPacked(attempt.id, entry));
  return prisma.response.findMany({where: {attemptId: attempt.id}});
}

/** Packs one attempt if it may be packed now. Returns whether it did. */
export async function packIfDone(attemptId: string): Promise<boolean> {
  const attempt = await prisma.attempt.findUnique({
    where: {id: attemptId},
    select: {
      status: true,
      manualPending: true,
      answers: true,
      liveExamId: true,
    },
  });
  if (!attempt || attempt.status !== AttemptStatus.SUBMITTED || attempt.manualPending) return false;
  if (readPacked(attempt.answers)) return false;

  if (attempt.liveExamId) return (await packLiveExamIfComplete(attempt.liveExamId)) > 0;
  return packAttempt(attemptId);
}

/**
 * A live exam's papers, all together, once it has ended and the last one is
 * checked — "results published" for the purpose of packing. Returns how many
 * attempts were packed.
 */
export async function packLiveExamIfComplete(liveExamId: string): Promise<number> {
  const exam = await prisma.liveExam.findUnique({
    where: {id: liveExamId},
    select: {state: true},
  });
  if (!exam || exam.state !== LiveState.ENDED) return 0;

  const open = await prisma.attempt.count({
    where: {
      liveExamId,
      OR: [{status: AttemptStatus.IN_PROGRESS}, {manualPending: true}],
    },
  });
  if (open > 0) return 0;

  const attempts = await prisma.attempt.findMany({
    where: {liveExamId, answers: {equals: Prisma.DbNull}},
    select: {id: true},
  });
  let packed = 0;
  for (const attempt of attempts) if (await packAttempt(attempt.id)) packed += 1;
  return packed;
}

/** Rows → JSON, rows deleted, in one transaction. */
export async function packAttempt(attemptId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.response.findMany({where: {attemptId}});
    const updated = await tx.attempt.updateMany({
      where: {
        id: attemptId,
        status: AttemptStatus.SUBMITTED,
        manualPending: false,
        answers: {equals: Prisma.DbNull},
      },
      data: {answers: rows.map(toPacked) as unknown as Prisma.InputJsonValue},
    });
    if (updated.count === 0) return false;
    await tx.response.deleteMany({where: {attemptId}});
    return true;
  });
}

/** JSON → rows again, for a re-check. A no-op on an unpacked attempt. */
export async function unpackAttempt(attemptId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const attempt = await tx.attempt.findUnique({
      where: {id: attemptId},
      select: {answers: true},
    });
    const packed = readPacked(attempt?.answers);
    if (!packed) return false;

    await tx.response.createMany({
      data: packed.map((entry) => {
        const row = fromPacked(attemptId, entry);
        return {
          ...row,
          answer: row.answer === null ? Prisma.DbNull : (row.answer as Prisma.InputJsonValue),
        };
      }),
      skipDuplicates: true,
    });
    await tx.attempt.update({where: {id: attemptId}, data: {answers: Prisma.DbNull}});
    return true;
  });
}

export interface PaperAnswerRow {
  attemptId: string;
  questionId: string;
  answer: Prisma.JsonValue | null;
  timeSpentS: number;
  marksAwarded: number | null;
  remark: string | null;
  checkedAt: Date | null;
  attempt: {userId: string; submittedAt: Date | null};
}

/**
 * Every submitted, non-preview answer to some questions of one paper, from
 * rows and from packed attempts alike, oldest paper first. The checking
 * screen reads this, so a finished (packed) paper stays there to re-check.
 */
export async function paperAnswers(
  paperId: string,
  questionIds: readonly string[],
): Promise<PaperAnswerRow[]> {
  const wanted = new Set(questionIds);
  const [rows, packed] = await Promise.all([
    prisma.response.findMany({
      where: {
        questionId: {in: [...wanted]},
        attempt: {status: AttemptStatus.SUBMITTED, paperId, isPreview: false},
      },
      select: {
        attemptId: true,
        questionId: true,
        answer: true,
        timeSpentS: true,
        marksAwarded: true,
        remark: true,
        checkedAt: true,
        attempt: {select: {userId: true, submittedAt: true}},
      },
    }),
    prisma.attempt.findMany({
      where: {
        paperId,
        status: AttemptStatus.SUBMITTED,
        isPreview: false,
        answers: {not: Prisma.DbNull},
      },
      select: {id: true, userId: true, submittedAt: true, answers: true},
    }),
  ]);

  const fromPacks: PaperAnswerRow[] = packed.flatMap((attempt) =>
    (readPacked(attempt.answers) ?? [])
      .filter((entry) => wanted.has(entry.q))
      .map((entry) => {
        const row = fromPacked(attempt.id, entry);
        return {
          attemptId: attempt.id,
          questionId: row.questionId,
          answer: row.answer,
          timeSpentS: row.timeSpentS,
          marksAwarded: row.marksAwarded,
          remark: row.remark,
          checkedAt: row.checkedAt,
          attempt: {userId: attempt.userId, submittedAt: attempt.submittedAt},
        };
      }),
  );

  return [...rows, ...fromPacks].sort(
    (a, b) => (a.attempt.submittedAt?.getTime() ?? 0) - (b.attempt.submittedAt?.getTime() ?? 0),
  );
}
