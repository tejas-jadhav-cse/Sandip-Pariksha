import {QType} from '@prisma/client';
import {prisma} from '../prisma';

/**
 * Roll-ups for a hand-marked answer (spec §14.1).
 *
 * The auto-scored half of this lives in `lib/attempts/service.ts`, where it
 * runs inside `finishAttempt`. Q7 and Q8 cannot: they have no mark until a
 * teacher gives one, days later. Without this the question-type chart shows
 * six bars and two gaps, which is precisely the pair a student most needs to
 * see — twenty of the eighty marks.
 *
 * Re-marking must not count twice, so this takes the previous mark and moves
 * the totals by the difference. The first mark adds an attempt and the
 * question's marks to what was offered; a change afterwards moves only what
 * was won.
 *
 * **"Correct" for a written answer is half marks or better.** `ConceptStat`
 * counts right-or-wrong, which a five-mark program does not divide into
 * neatly. Half is the line between a student who knew the concept and one
 * who did not; it only feeds the weak-concept list and the heat-map, never a
 * mark on a paper.
 */

const PASS_FRACTION = 0.5;

export async function rollUpManualMark(input: {
  userId: string;
  conceptId: string;
  type: QType;
  questionMarks: number;
  previousMarks: number | null;
  marks: number;
}): Promise<void> {
  if (input.type !== QType.SHORT && input.type !== QType.CODE) return;

  const first = input.previousMarks === null;
  const wasCorrect =
    input.previousMarks !== null && input.previousMarks >= input.questionMarks * PASS_FRACTION;
  const isCorrect = input.marks >= input.questionMarks * PASS_FRACTION;

  const correctDelta = (isCorrect ? 1 : 0) - (first ? 0 : wasCorrect ? 1 : 0);
  const marksDelta = input.marks - (input.previousMarks ?? 0);

  const now = new Date();

  await prisma.conceptStat.upsert({
    where: {userId_conceptId: {userId: input.userId, conceptId: input.conceptId}},
    create: {
      userId: input.userId,
      conceptId: input.conceptId,
      attempts: 1,
      correct: isCorrect ? 1 : 0,
      lastAt: now,
    },
    update: {
      attempts: {increment: first ? 1 : 0},
      correct: {increment: correctDelta},
      lastAt: now,
    },
  });

  await prisma.typeStat.upsert({
    where: {userId_qtype: {userId: input.userId, qtype: input.type}},
    create: {
      userId: input.userId,
      qtype: input.type,
      attempts: 1,
      correct: input.marks,
      possible: input.questionMarks,
    },
    update: {
      attempts: {increment: first ? 1 : 0},
      correct: {increment: marksDelta},
      possible: {increment: first ? input.questionMarks : 0},
    },
  });
}
