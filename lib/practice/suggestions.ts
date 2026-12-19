import type {QType} from '@prisma/client';
import type {StudentContext} from '../attempts/context';
import {WEAK_LIMIT, WEAK_MIN_ATTEMPTS} from '../analytics/student';
import {prisma} from '../prisma';
import {PRACTICE_TYPES} from './bundle';

/**
 * Practice's other ways in (v2 §3): by question type, and by the concepts
 * this student is weakest in — both sessions the session page already
 * supports (`?type=`, `?concept=`), which nothing on Practice offered.
 *
 * Two small reads of the roll-ups the papers and practice summaries keep:
 * no question is drawn here.
 */

export interface TypeSuggestion {
  type: QType;
  /** Marks won over marks offered, 0–1, or null when never tried. */
  accuracy: number | null;
}

export interface WeakSuggestion {
  code: string;
  name: string;
  chapterName: string;
  accuracy: number;
}

export async function practiceSuggestions(
  context: StudentContext,
): Promise<{types: TypeSuggestion[]; weak: WeakSuggestion[]}> {
  const [typeStats, conceptStats] = await Promise.all([
    prisma.typeStat.findMany({
      where: {userId: context.userId, qtype: {in: [...PRACTICE_TYPES]}},
      select: {qtype: true, correct: true, possible: true},
    }),
    prisma.conceptStat.findMany({
      where: {
        userId: context.userId,
        attempts: {gte: WEAK_MIN_ATTEMPTS},
        concept: {versionId: context.versionId, topic: {chapter: {subjectId: context.subjectId}}},
      },
      select: {
        attempts: true,
        correct: true,
        concept: {
          select: {
            code: true,
            name: true,
            topic: {select: {chapter: {select: {number: true, name: true}}}},
          },
        },
      },
    }),
  ]);

  const byType = new Map(typeStats.map((row) => [row.qtype, row]));
  return {
    types: PRACTICE_TYPES.map((type) => {
      const stat = byType.get(type);
      return {type, accuracy: stat && stat.possible > 0 ? stat.correct / stat.possible : null};
    }),
    weak: weakest(
      conceptStats.map((row) => ({
        code: row.concept.code,
        name: row.concept.name,
        chapterName: `${row.concept.topic.chapter.number} ${row.concept.topic.chapter.name}`,
        accuracy: row.correct / row.attempts,
      })),
    ),
  };
}

/** Lowest accuracy first, as many as Home shows. Pure. */
export function weakest<T extends {accuracy: number; code: string}>(rows: T[]): T[] {
  return [...rows]
    .sort((a, b) => a.accuracy - b.accuracy || a.code.localeCompare(b.code))
    .slice(0, WEAK_LIMIT);
}
