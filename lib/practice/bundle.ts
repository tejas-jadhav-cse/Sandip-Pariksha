import {PubStatus, QType} from '@prisma/client';
import type {StudentContext} from '../attempts/context';
import type {KeyedQuestion} from '../engine/check';
import type {Difficulty} from '../engine/difficulty';
import {prisma} from '../prisma';

/**
 * A chapter's practice questions, with their answers, cached (v2 §4).
 *
 * Practice is checked in the browser, so a session needs the keys. Every
 * session in a chapter needs the same rows, so they are read once and kept
 * for ten minutes, keyed by subject, chapter and the bank's version for that
 * chapter. The version is the newest `updatedAt` and the row count: a teacher
 * who edits, approves, archives or RESERVES a question changes it, and the
 * next session reads the bank afresh instead of waiting out the ten minutes.
 *
 * Kept in this process's memory. Production is one web process (spec §19);
 * a second one would simply hold its own copy.
 *
 * PUBLISHED only, Q1–Q6 only. A RESERVED question is held back for a live
 * exam (D-62) and never reaches a practice bundle.
 */

export const BUNDLE_TTL_MS = 10 * 60 * 1000;

export const PRACTICE_TYPES: readonly QType[] = [
  QType.FIB,
  QType.TF,
  QType.MCQ1,
  QType.MCQ2,
  QType.MCQ3,
  QType.MATCH,
];

export interface BundleQuestion extends KeyedQuestion {
  body: string;
  codeLanguage: string | null;
  difficulty: Difficulty;
  conceptId: string;
  chapterId: string;
  chapterCode: string;
}

const cache = new Map<string, {at: number; questions: BundleQuestion[]}>();

export async function chapterBundle(
  context: StudentContext,
  chapter: {id: string; code: string},
  now: number = Date.now(),
): Promise<BundleQuestion[]> {
  const where = {
    type: {in: [...PRACTICE_TYPES]},
    concept: {versionId: context.versionId, topic: {chapterId: chapter.id}},
  };

  // Every status, so a question leaving PUBLISHED changes the version too.
  const version = await prisma.question.aggregate({
    where,
    _max: {updatedAt: true},
    _count: {_all: true},
  });
  const key = [
    context.subjectId,
    chapter.code,
    version._max.updatedAt?.getTime() ?? 0,
    version._count._all,
  ].join(':');

  const hit = cache.get(key);
  if (hit && now - hit.at < BUNDLE_TTL_MS) return hit.questions;

  const rows = await prisma.question.findMany({
    // A paper-only question stays out of practice (D-126).
    where: {...where, status: PubStatus.PUBLISHED, inPractice: true},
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
      difficulty: true,
      conceptId: true,
    },
  });

  const questions: BundleQuestion[] = rows.map((row) => ({
    ...row,
    chapterId: chapter.id,
    chapterCode: chapter.code,
  }));

  // Old versions of this chapter's bundle are dead weight now.
  for (const existing of cache.keys()) {
    if (existing.startsWith(`${context.subjectId}:${chapter.code}:`)) cache.delete(existing);
  }
  cache.set(key, {at: now, questions});
  return questions;
}

/** For tests: forget everything. */
export function clearBundleCache(): void {
  cache.clear();
}
