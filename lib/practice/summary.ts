import {Prisma, PubStatus} from '@prisma/client';
import type {StudentContext} from '../attempts/context';
import {prisma} from '../prisma';

/**
 * Saving a finished practice session (v2 §4): one request, one row.
 *
 * The verdicts come from the browser, which checked them with the same code
 * the server would have (`lib/engine/check.ts`). They are trusted for
 * practice only, and only so far: every question id must be in this
 * student's own published bank, a mark is clamped to what the question is
 * worth, and a summary is cumulative: a second post with the same session id
 * (a beacon when the tab was hidden, then the post at the end) adds only the
 * answers not already saved.
 */

export interface SessionSummaryInput {
  clientId: string;
  kind: 'CHAPTER' | 'CONCEPT' | 'MISTAKES' | 'BOOKMARKS' | 'TYPE';
  chapterId: string | null;
  conceptId: string | null;
  startedAt: Date;
  timeTakenS: number;
  results: {questionId: string; isCorrect: boolean; marksAwarded: number}[];
}

export type SaveOutcome = {ok: true; id: string; duplicate: boolean} | {ok: false; reason: 'empty'};

export async function saveSessionSummary(
  context: StudentContext,
  input: SessionSummaryInput,
): Promise<SaveOutcome> {
  const existing = await prisma.practiceSession.findUnique({
    where: {clientId: input.clientId},
    select: {id: true, userId: true, wrongQuestionIds: true, correctQuestionIds: true},
  });
  // Someone else's id is simply not this student's session.
  if (existing && existing.userId !== context.userId) return {ok: false, reason: 'empty'};

  const ids = [...new Set(input.results.map((result) => result.questionId))];
  const questions = await prisma.question.findMany({
    where: {
      id: {in: ids},
      status: PubStatus.PUBLISHED,
      concept: {versionId: context.versionId, topic: {chapter: {subjectId: context.subjectId}}},
    },
    select: {id: true, type: true, marks: true, conceptId: true},
  });
  const byId = new Map(questions.map((question) => [question.id, question]));

  // One verdict per question: the last one sent wins.
  const verdicts = new Map<string, {isCorrect: boolean; marksAwarded: number}>();
  for (const result of input.results) {
    const question = byId.get(result.questionId);
    if (!question) continue;
    const marks = Math.max(0, Math.min(question.marks, Number(result.marksAwarded) || 0));
    verdicts.set(result.questionId, {isCorrect: result.isCorrect === true, marksAwarded: marks});
  }
  if (verdicts.size === 0) return {ok: false, reason: 'empty'};

  if (existing) return mergeInto(existing, verdicts, byId, input, context.userId);

  const wrong = [...verdicts].filter(([, v]) => !v.isCorrect).map(([id]) => id);
  const right = [...verdicts].filter(([, v]) => v.isCorrect).map(([id]) => id);
  const now = new Date();

  const chapterIds = new Set(context.chapters.map((chapter) => chapter.id));

  try {
    const created = await prisma.practiceSession.create({
      data: {
        clientId: input.clientId,
        userId: context.userId,
        streamId: context.streamId,
        subjectId: context.subjectId,
        kind: input.kind,
        chapterId: input.chapterId && chapterIds.has(input.chapterId) ? input.chapterId : null,
        conceptId:
          input.conceptId && questions.some((question) => question.conceptId === input.conceptId)
            ? input.conceptId
            : null,
        attempted: verdicts.size,
        correct: right.length,
        timeTakenS: Math.max(0, Math.min(86_400, Math.round(input.timeTakenS))),
        wrongQuestionIds: wrong,
        correctQuestionIds: right,
        startedAt: input.startedAt > now ? now : input.startedAt,
        endedAt: now,
      },
      select: {id: true},
    });

    await rollUpSession(context.userId, verdicts, byId, now);
    return {ok: true, id: created.id, duplicate: false};
  } catch (error) {
    // The beacon and the post raced each other to the unique index.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const saved = await prisma.practiceSession.findUnique({
        where: {clientId: input.clientId},
        select: {id: true},
      });
      if (saved) return {ok: true, id: saved.id, duplicate: true};
    }
    throw error;
  }
}

/**
 * A later summary of a session already saved — the tab was hidden, a beacon
 * went, and the student came back and carried on. Answers already counted
 * are not counted again; new ones are added and rolled up.
 */
async function mergeInto(
  existing: {id: string; wrongQuestionIds: string[]; correctQuestionIds: string[]},
  verdicts: Map<string, {isCorrect: boolean; marksAwarded: number}>,
  byId: Map<string, {type: string; marks: number; conceptId: string}>,
  input: SessionSummaryInput,
  userId: string,
): Promise<SaveOutcome> {
  const seen = new Set([...existing.wrongQuestionIds, ...existing.correctQuestionIds]);
  const fresh = new Map([...verdicts].filter(([id]) => !seen.has(id)));
  if (fresh.size === 0) return {ok: true, id: existing.id, duplicate: true};

  const wrong = [...existing.wrongQuestionIds];
  const right = [...existing.correctQuestionIds];
  for (const [id, verdict] of fresh) (verdict.isCorrect ? right : wrong).push(id);

  const now = new Date();
  await prisma.practiceSession.update({
    where: {id: existing.id},
    data: {
      attempted: wrong.length + right.length,
      correct: right.length,
      wrongQuestionIds: wrong,
      correctQuestionIds: right,
      timeTakenS: Math.max(0, Math.min(86_400, Math.round(input.timeTakenS))),
      endedAt: now,
    },
  });
  await rollUpSession(userId, fresh, byId, now);
  return {ok: true, id: existing.id, duplicate: false};
}

/**
 * The same concept and question-type roll-ups an exam paper writes
 * (spec §14.1), so weak concepts and the type bars include practice.
 */
async function rollUpSession(
  userId: string,
  verdicts: Map<string, {isCorrect: boolean; marksAwarded: number}>,
  byId: Map<string, {type: string; marks: number; conceptId: string}>,
  now: Date,
): Promise<void> {
  const concepts = new Map<string, {attempts: number; correct: number}>();
  const types = new Map<string, {attempts: number; correct: number; possible: number}>();

  for (const [id, verdict] of verdicts) {
    const question = byId.get(id)!;
    const concept = concepts.get(question.conceptId) ?? {attempts: 0, correct: 0};
    concept.attempts += 1;
    concept.correct += verdict.isCorrect ? 1 : 0;
    concepts.set(question.conceptId, concept);

    const type = types.get(question.type) ?? {attempts: 0, correct: 0, possible: 0};
    type.attempts += 1;
    type.correct += verdict.marksAwarded;
    type.possible += question.marks;
    types.set(question.type, type);
  }

  await prisma.$transaction([
    ...[...concepts].map(([conceptId, value]) =>
      prisma.conceptStat.upsert({
        where: {userId_conceptId: {userId, conceptId}},
        create: {userId, conceptId, attempts: value.attempts, correct: value.correct, lastAt: now},
        update: {
          attempts: {increment: value.attempts},
          correct: {increment: value.correct},
          lastAt: now,
        },
      }),
    ),
    ...[...types].map(([qtype, value]) =>
      prisma.typeStat.upsert({
        where: {userId_qtype: {userId, qtype: qtype as never}},
        create: {
          userId,
          qtype: qtype as never,
          attempts: value.attempts,
          correct: value.correct,
          possible: value.possible,
        },
        update: {
          attempts: {increment: value.attempts},
          correct: {increment: value.correct},
          possible: {increment: value.possible},
        },
      }),
    ),
  ]);
}
