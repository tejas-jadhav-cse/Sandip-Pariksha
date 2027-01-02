import {LiveState, PaperKind, PubStatus} from '@prisma/client';
import {audit} from '../audit';
import type {CurrentUser} from '../auth/current-user';
import {prisma} from '../prisma';

/**
 * Questions held back for a live exam (D-62).
 *
 * A question uploaded with a live paper is RESERVED: approved, in the bank,
 * and invisible to every generator and every student-facing page until
 * somebody decides otherwise. The reason is the obvious one — a student who
 * met Q7.3 in a practice mock on Tuesday is not sitting the same exam on
 * Friday as the student who did not.
 *
 * Nothing releases on its own. When the exam ends a teacher chooses, and the
 * default is to keep them reserved: a paper worth setting once is usually
 * worth setting again next year, and releasing is the irreversible half of
 * the choice.
 */

export interface ReservedSummary {
  /** Questions in this paper that are held back. */
  reserved: number;
  /**
   * Questions in this paper that are ALREADY in the practice bank, because
   * the paper was built from existing questions rather than uploaded. Those
   * cannot be un-published — students may have seen them.
   */
  alreadyPublic: number;
  total: number;
}

export async function reservedSummary(paperId: string): Promise<ReservedSummary> {
  const items = await prisma.paperItem.findMany({
    where: {paperId},
    select: {question: {select: {status: true}}},
  });

  return {
    reserved: items.filter((item) => item.question.status === PubStatus.RESERVED).length,
    alreadyPublic: items.filter((item) => item.question.status === PubStatus.PUBLISHED).length,
    total: items.length,
  };
}

/**
 * Moves a finished exam's reserved questions into the practice bank.
 *
 * A question another live paper holds for an exam that has not run yet stays
 * held back: a later paper may have reused it (D-172).
 */
export async function releaseReservedQuestions(
  user: CurrentUser,
  liveExamId: string,
): Promise<{ok: true; released: number} | {ok: false; reason: 'not-found' | 'not-ended'}> {
  const exam = await prisma.liveExam.findUnique({
    where: {id: liveExamId},
    select: {paperId: true, state: true},
  });
  if (!exam) return {ok: false, reason: 'not-found'};
  // Only after the exam: released mid-exam, its questions would start
  // turning up in the practice mocks of students still writing it.
  if (exam.state !== LiveState.ENDED) return {ok: false, reason: 'not-ended'};

  const items = await prisma.paperItem.findMany({
    where: {
      paperId: exam.paperId,
      question: {
        status: PubStatus.RESERVED,
        paperItems: {
          none: {
            paperId: {not: exam.paperId},
            paper: {
              kind: PaperKind.LIVE,
              OR: [{liveExams: {none: {}}}, {liveExams: {some: {state: {not: LiveState.ENDED}}}}],
            },
          },
        },
      },
    },
    select: {questionId: true},
  });
  if (items.length === 0) return {ok: true, released: 0};

  const ids = items.map((item) => item.questionId);
  await prisma.question.updateMany({
    where: {id: {in: ids}, status: PubStatus.RESERVED},
    data: {status: PubStatus.PUBLISHED},
  });

  await audit({
    actorId: user.id,
    action: 'live.releaseQuestions',
    entity: 'LiveExam',
    entityId: liveExamId,
    after: {released: ids.length, paperId: exam.paperId},
  });

  return {ok: true, released: ids.length};
}
