import type {SectionCode} from '../engine/blueprint';
import {shuffle} from '../engine/random';
import type {PaperItemRef} from '../engine/view';
import type {QuestionTypeCode} from '../questions/definition';

/**
 * Picking a practice session's questions out of a pool (v2 §4) — pure.
 *
 * A session is 20–30 questions: `SESSION_SIZE` displayed questions where the
 * pool allows, fewer when it does not. Match pairs are one displayed question
 * of up to four pairs, as the board prints Q6 (D-16), and only when there are
 * at least two pairs to match.
 *
 * Varied per session by the random source; the cached bundle is the same.
 */

export const SESSION_SIZE = 25;
export const SESSION_MAX = 30;
export const MATCH_PAIRS = {min: 2, max: 4} as const;

const SECTION_OF: Record<string, SectionCode> = {
  FIB: 'Q1',
  TF: 'Q2',
  MCQ1: 'Q3',
  MCQ2: 'Q4',
  MCQ3: 'Q5',
  MATCH: 'Q6',
};

export interface PoolQuestion {
  id: string;
  type: QuestionTypeCode;
}

/**
 * `order: 'given'` keeps the pool's order (mistakes, newest first) and only
 * trims; `'random'` shuffles first.
 */
export function pickBatch(
  pool: readonly PoolQuestion[],
  rng: () => number,
  options: {size?: number; order?: 'random' | 'given'} = {},
): PaperItemRef[] {
  const size = Math.min(options.size ?? SESSION_SIZE, SESSION_MAX);
  const ordered = options.order === 'given' ? [...pool] : shuffle([...pool], rng);

  const pairs = ordered.filter((question) => question.type === 'MATCH');
  const singles = ordered.filter((question) => question.type !== 'MATCH' && SECTION_OF[question.type]);

  const usePairs = pairs.length >= MATCH_PAIRS.min ? pairs.slice(0, MATCH_PAIRS.max) : [];
  const singleCount = Math.max(0, size - (usePairs.length > 0 ? 1 : 0));
  const chosen = singles.slice(0, singleCount);

  const positions = new Map<SectionCode, number>();
  const item = (question: PoolQuestion): PaperItemRef => {
    const section = SECTION_OF[question.type]!;
    const position = (positions.get(section) ?? 0) + 1;
    positions.set(section, position);
    return {section, position, questionId: question.id, orGroup: null};
  };

  return [...chosen.map(item), ...usePairs.map(item)];
}
