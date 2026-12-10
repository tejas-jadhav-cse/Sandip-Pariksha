import {PubStatus, VersionStatus} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import {prisma} from '../prisma';
import {can} from '../rbac';

/**
 * Who may open a picture that belongs to a question (spec §13.2, §16).
 *
 * The same shape as `lib/content/access.ts`, and the same reason for having it
 * in one function: a diagram inside an unapproved Q4 is the answer to a
 * question that has not been asked yet.
 *
 *  1. Nobody signed out.
 *  2. Faculty and the super admin, always — they are writing the questions.
 *  3. A student only when the question is PUBLISHED, in the ACTIVE syllabus
 *     version, in their own stream, and their standard is live.
 */

export type QuestionRefusal = 'signed-out' | 'not-found';

export type QuestionImageAccess =
  {ok: true; questionId: string} | {ok: false; refusal: QuestionRefusal};

export async function questionImageForViewer(
  user: CurrentUser | null,
  questionId: string,
): Promise<QuestionImageAccess> {
  if (!user) return {ok: false, refusal: 'signed-out'};

  const question = await prisma.question.findUnique({
    where: {id: questionId},
    select: {
      id: true,
      status: true,
      concept: {
        select: {
          version: {select: {status: true}},
          topic: {select: {chapter: {select: {stream: {select: {code: true}}}}}},
        },
      },
    },
  });
  if (!question) return {ok: false, refusal: 'not-found'};

  if (can(user, 'questions.manage')) return {ok: true, questionId: question.id};

  const student = user.student;
  if (!student || !student.standardIsLive) return {ok: false, refusal: 'not-found'};
  if (question.status !== PubStatus.PUBLISHED) return {ok: false, refusal: 'not-found'};
  if (question.concept.version.status !== VersionStatus.ACTIVE) {
    return {ok: false, refusal: 'not-found'};
  }
  if (question.concept.topic.chapter.stream.code !== student.streamCode) {
    return {ok: false, refusal: 'not-found'};
  }

  return {ok: true, questionId: question.id};
}
