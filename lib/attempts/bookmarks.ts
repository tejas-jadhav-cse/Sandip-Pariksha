import {PubStatus} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import {prisma} from '../prisma';
import type {QuestionTypeCode} from '../questions/definition';
import {studentContext} from './context';

/**
 * Bookmarks and mistakes (spec §12.2 `/s/bookmarks`).
 *
 * Two lists that answer the same question — "what should I look at again?" —
 * from opposite directions: one the student chose, one their answers chose for
 * them. They share a screen because they share an action: practise these.
 *
 * Neither list carries an answer. A bookmarked question is shown as a question.
 */

export interface SavedQuestion {
  questionId: string;
  type: QuestionTypeCode;
  body: string;
  marks: number;
  conceptId: string;
  conceptCode: string;
  conceptName: string;
  chapterCode: string;
  chapterName: string;
}

export interface MistakeQuestion extends SavedQuestion {
  /** When they last got it wrong. */
  lastAt: Date;
}

/** Adds or removes a bookmark. Returns what it now is. */
export async function toggleBookmark(user: CurrentUser, questionId: string): Promise<boolean> {
  const context = await studentContext(user);
  if (!context) return false;

  // The question has to be one this student could legitimately have met.
  const question = await prisma.question.findFirst({
    where: {
      id: questionId,
      status: PubStatus.PUBLISHED,
      concept: {versionId: context.versionId, topic: {chapter: {subjectId: context.subjectId}}},
    },
    select: {id: true},
  });
  if (!question) return false;

  const existing = await prisma.bookmark.findUnique({
    where: {userId_questionId: {userId: user.id, questionId}},
  });

  if (existing) {
    await prisma.bookmark.delete({where: {userId_questionId: {userId: user.id, questionId}}});
    return false;
  }

  await prisma.bookmark.create({data: {userId: user.id, questionId}});
  return true;
}

export async function listBookmarks(user: CurrentUser): Promise<SavedQuestion[]> {
  const rows = await prisma.bookmark.findMany({
    where: {userId: user.id},
    orderBy: {createdAt: 'desc'},
    select: {questionId: true},
  });
  if (rows.length === 0) return [];

  return describe(rows.map((row) => row.questionId));
}

/**
 * The questions this student got wrong and has not since got right.
 *
 * Same "latest word wins" rule as the mistakes practice paper, so the list and
 * the paper built from it always agree.
 */
export async function listMistakes(user: CurrentUser, limit = 50): Promise<MistakeQuestion[]> {
  const responses = await prisma.response.findMany({
    where: {attempt: {userId: user.id}, isCorrect: {not: null}},
    orderBy: {attempt: {startedAt: 'desc'}},
    select: {questionId: true, isCorrect: true, attempt: {select: {startedAt: true}}},
  });

  const latest = new Map<string, {correct: boolean; at: Date}>();
  for (const response of responses) {
    if (latest.has(response.questionId)) continue;
    latest.set(response.questionId, {
      correct: response.isCorrect!,
      at: response.attempt.startedAt,
    });
  }

  const wrong = [...latest.entries()]
    .filter(([, entry]) => !entry.correct)
    .sort((a, b) => b[1].at.getTime() - a[1].at.getTime())
    .slice(0, limit);

  const described = await describe(wrong.map(([questionId]) => questionId));
  const at = new Map(wrong.map(([questionId, entry]) => [questionId, entry.at]));

  return described.map((question) => ({
    ...question,
    lastAt: at.get(question.questionId) ?? new Date(0),
  }));
}

/** Names and places a list of question ids, keeping the order it was given. */
async function describe(questionIds: readonly string[]): Promise<SavedQuestion[]> {
  if (questionIds.length === 0) return [];

  const questions = await prisma.question.findMany({
    where: {id: {in: [...questionIds]}},
    select: {
      id: true,
      type: true,
      body: true,
      marks: true,
      conceptId: true,
      concept: {
        select: {
          code: true,
          name: true,
          topic: {select: {chapter: {select: {code: true, name: true}}}},
        },
      },
    },
  });

  const byId = new Map(
    questions.map((question) => [
      question.id,
      {
        questionId: question.id,
        type: question.type,
        body: question.body,
        marks: question.marks,
        conceptId: question.conceptId,
        conceptCode: question.concept.code,
        conceptName: question.concept.name,
        chapterCode: question.concept.topic.chapter.code,
        chapterName: question.concept.topic.chapter.name,
      },
    ]),
  );

  return questionIds.flatMap((id) => {
    const question = byId.get(id);
    return question ? [question] : [];
  });
}
