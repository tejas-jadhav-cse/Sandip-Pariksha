import {describe, expect, it} from 'vitest';
import {
  EXTRA_RIGHT_ITEMS,
  type MatchPairItem,
  assembleMatchQuestion,
  selectMatchPairs,
} from '../../lib/engine/match';
import {mulberry32} from '../../lib/engine/random';
import {COMMERCE_BLUEPRINT, SCIENCE_BLUEPRINT} from '../../prisma/seed/blueprints';
import {
  buildSampleQuestionsForChapter,
  type SampleConceptRef,
} from '../../prisma/seed/sample-questions';

/**
 * Q6 is the one section whose bank shape differs from what it displays
 * (D-16): four one-mark pair rows, drawn one per chapter, shown as a single
 * four-pair question against five right-column items.
 *
 * These tests run the real seed generator's MATCH rows through the real
 * selector and assembler, so the two halves of the decision are checked
 * against each other rather than against a hand-written fixture.
 */

function concepts(chapterCode: string, count = 3): SampleConceptRef[] {
  return Array.from({length: count}, (_, i) => ({
    id: `${chapterCode}-concept-${i}`,
    code: `${chapterCode}.${i}`,
    name: `${chapterCode} concept ${i}`,
  }));
}

/** The MATCH pool the seed leaves behind, keyed by chapter. */
function poolFromSeed(blueprint: typeof SCIENCE_BLUEPRINT): Record<string, MatchPairItem[]> {
  const pool: Record<string, MatchPairItem[]> = {};

  for (const chapterCode of Object.keys(blueprint.matrix)) {
    const rows = buildSampleQuestionsForChapter({
      blueprint,
      chapterCode,
      concepts: concepts(chapterCode),
      createdById: 'seed',
      repeats: 3,
    }).filter((row) => row.type === 'MATCH');

    pool[chapterCode] = rows.map((row, index) => ({
      questionId: `${chapterCode}-match-${index}`,
      left: row.body,
      right: row.answerKey as string,
      distractors: (row.options as {distractors: string[]}).distractors,
    }));
  }

  return pool;
}

describe.each([
  ['XII Science', SCIENCE_BLUEPRINT],
  ['XII Commerce', COMMERCE_BLUEPRINT],
])('a full mock for %s', (_name, blueprint) => {
  const pool = poolFromSeed(blueprint);

  it('stores Q6 as one-mark pair items, not four-pair blocks', () => {
    for (const [chapterCode, pairs] of Object.entries(pool)) {
      const need = blueprint.matrix[chapterCode]?.Q6 ?? 0;
      if (need === 0) {
        expect(pairs).toHaveLength(0);
        continue;
      }
      // Three times over, as M1's Definition of Done requires.
      expect(pairs.length).toBe(need * 3);
      for (const pair of pairs) {
        expect(pair.left).toBeTruthy();
        expect(pair.right).toBeTruthy();
        expect(pair.distractors.length).toBeGreaterThan(0);
      }
    }
  });

  it('draws exactly four pairs, one per chapter the blueprint names', () => {
    const selection = selectMatchPairs(blueprint, pool, mulberry32(1));
    expect(selection.ok).toBe(true);
    if (!selection.ok) return;

    expect(selection.pairs).toHaveLength(4);

    const chaptersWithQ6 = Object.entries(blueprint.matrix)
      .filter(([, row]) => (row.Q6 ?? 0) > 0)
      .map(([code]) => code);
    expect(chaptersWithQ6).toHaveLength(4);

    // Each selected pair came from a chapter that asked for one.
    for (const chapterCode of chaptersWithQ6) {
      const fromChapter = selection.pairs.filter((p) => p.questionId.startsWith(chapterCode));
      expect(fromChapter).toHaveLength(blueprint.matrix[chapterCode]?.Q6 ?? 0);
    }
  });

  it('shows four left items against five right items', () => {
    const selection = selectMatchPairs(blueprint, pool, mulberry32(7));
    if (!selection.ok) throw new Error('selection failed');

    const q6 = assembleMatchQuestion(selection.pairs, mulberry32(7));

    expect(q6.pairs).toHaveLength(4);
    expect(q6.rightColumn).toHaveLength(4 + EXTRA_RIGHT_ITEMS);
    expect(q6.distractorIndexes).toHaveLength(EXTRA_RIGHT_ITEMS);
    expect(q6.marks).toBe(4);
  });

  it('points every left item at its own right item', () => {
    const selection = selectMatchPairs(blueprint, pool, mulberry32(11));
    if (!selection.ok) throw new Error('selection failed');

    const q6 = assembleMatchQuestion(selection.pairs, mulberry32(11));
    const byId = new Map(selection.pairs.map((p) => [p.questionId, p]));

    for (const shown of q6.pairs) {
      const source = byId.get(shown.questionId)!;
      expect(shown.left).toBe(source.left);
      expect(q6.rightColumn[shown.answerIndex]).toBe(source.right);
    }

    // No two left items share an answer, and no answer is left unused.
    const used = new Set(q6.pairs.map((p) => p.answerIndex));
    expect(used.size).toBe(4);
  });

  it('never offers a distractor that is another pair’s answer', () => {
    const selection = selectMatchPairs(blueprint, pool, mulberry32(13));
    if (!selection.ok) throw new Error('selection failed');

    const q6 = assembleMatchQuestion(selection.pairs, mulberry32(13));
    const answers = new Set(selection.pairs.map((p) => p.right));

    for (const index of q6.distractorIndexes) {
      expect(answers.has(q6.rightColumn[index]!)).toBe(false);
    }
  });

  it('is reproducible from its seed and varies between seeds', () => {
    const one = assembleMatchQuestion(
      (selectMatchPairs(blueprint, pool, mulberry32(42)) as {pairs: MatchPairItem[]}).pairs,
      mulberry32(42),
    );
    const same = assembleMatchQuestion(
      (selectMatchPairs(blueprint, pool, mulberry32(42)) as {pairs: MatchPairItem[]}).pairs,
      mulberry32(42),
    );
    const other = assembleMatchQuestion(
      (selectMatchPairs(blueprint, pool, mulberry32(99)) as {pairs: MatchPairItem[]}).pairs,
      mulberry32(99),
    );

    expect(same).toEqual(one);
    expect(other).not.toEqual(one);
  });
});

describe('selectMatchPairs reports a short bank', () => {
  it('names the chapter and how many pairs are missing', () => {
    const pool = poolFromSeed(SCIENCE_BLUEPRINT);
    // Empty one chapter that the blueprint asks a pair from.
    const emptied = Object.keys(pool).find(
      (code) => (SCIENCE_BLUEPRINT.matrix[code]?.Q6 ?? 0) > 0,
    )!;
    pool[emptied] = [];

    const selection = selectMatchPairs(SCIENCE_BLUEPRINT, pool, mulberry32(3));
    expect(selection.ok).toBe(false);
    if (selection.ok) return;

    expect(selection.shortCells).toEqual([{chapterCode: emptied, section: 'Q6', need: 1, have: 0}]);
  });
});
