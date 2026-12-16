import {describe, expect, it} from 'vitest';
import {MATCH_PAIRS, SESSION_MAX, pickBatch, type PoolQuestion} from '../../lib/practice/batch';
import {mulberry32} from '../../lib/engine/random';

/**
 * Session sizes (D-125): a student picks 10, 20 or 30 questions, capped at
 * what the chapter holds. Match pairs make one displayed question.
 */

function pool(singles: number, pairs = 0): PoolQuestion[] {
  return [
    ...Array.from({length: singles}, (_, index) => ({id: `s${index}`, type: 'TF' as const})),
    ...Array.from({length: pairs}, (_, index) => ({id: `m${index}`, type: 'MATCH' as const})),
  ];
}

/** Displayed questions: every single, and one per run of match pairs. */
function displayed(items: ReturnType<typeof pickBatch>): number {
  const singles = items.filter((item) => item.section !== 'Q6').length;
  return singles + (items.some((item) => item.section === 'Q6') ? 1 : 0);
}

describe('pickBatch sizes', () => {
  it.each([10, 20, 30])('shows exactly %i questions when the bank has plenty', (size) => {
    const items = pickBatch(pool(60, 6), mulberry32(7), {size});
    expect(displayed(items)).toBe(size);
  });

  it('never shows more than the session maximum', () => {
    expect(displayed(pickBatch(pool(80), mulberry32(1), {size: 99}))).toBe(SESSION_MAX);
  });

  it('shows what there is when the bank is smaller than the size asked for', () => {
    expect(displayed(pickBatch(pool(7), mulberry32(3), {size: 10}))).toBe(7);
  });

  it('counts a run of match pairs as one question', () => {
    const items = pickBatch(pool(9, MATCH_PAIRS.max), mulberry32(5), {size: 10});
    expect(items.filter((item) => item.section === 'Q6')).toHaveLength(MATCH_PAIRS.max);
    expect(displayed(items)).toBe(10);
  });

  it('never repeats a question', () => {
    const items = pickBatch(pool(40, 4), mulberry32(11), {size: 30});
    expect(new Set(items.map((item) => item.questionId)).size).toBe(items.length);
  });
});
