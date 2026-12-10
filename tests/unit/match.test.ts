import {describe, expect, it} from 'vitest';
import {EXTRA_RIGHT_ITEMS, type MatchPairItem, assembleMatchQuestion} from '../../lib/engine/match';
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
 * assembler, so the two halves of the decision are checked against each other
 * rather than against a hand-written fixture. Which pairs a paper draws is a
 * blueprint cell like any other and is tested in paper.test.ts.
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

/** The pairs one paper would carry: the blueprint's Q6 column, chapter by chapter. */
function pairsForOnePaper(
  blueprint: typeof SCIENCE_BLUEPRINT,
  pool: Record<string, MatchPairItem[]>,
): MatchPairItem[] {
  return Object.entries(blueprint.matrix).flatMap(([chapterCode, row]) =>
    (pool[chapterCode] ?? []).slice(0, row.Q6 ?? 0),
  );
}

describe.each([
  ['XII Science', SCIENCE_BLUEPRINT],
  ['XII Commerce', COMMERCE_BLUEPRINT],
])('a full mock for %s', (_name, blueprint) => {
  const pool = poolFromSeed(blueprint);
  const pairs = pairsForOnePaper(blueprint, pool);

  it('stores Q6 as one-mark pair items, not four-pair blocks', () => {
    for (const [chapterCode, rows] of Object.entries(pool)) {
      const need = blueprint.matrix[chapterCode]?.Q6 ?? 0;
      if (need === 0) {
        expect(rows).toHaveLength(0);
        continue;
      }
      // Three times over, as M1's Definition of Done requires.
      expect(rows.length).toBe(need * 3);
      for (const pair of rows) {
        expect(pair.left).toBeTruthy();
        expect(pair.right).toBeTruthy();
        expect(pair.distractors.length).toBeGreaterThan(0);
      }
    }
  });

  it('shows four left items against five right items', () => {
    const q6 = assembleMatchQuestion(pairs, mulberry32(7));

    expect(q6.pairs).toHaveLength(4);
    expect(q6.rightColumn).toHaveLength(4 + EXTRA_RIGHT_ITEMS);
    expect(q6.distractorIndexes).toHaveLength(EXTRA_RIGHT_ITEMS);
    expect(q6.marks).toBe(4);
  });

  it('points every left item at its own right item', () => {
    const q6 = assembleMatchQuestion(pairs, mulberry32(11));
    const byId = new Map(pairs.map((pair) => [pair.questionId, pair]));

    for (const shown of q6.pairs) {
      const source = byId.get(shown.questionId)!;
      expect(shown.left).toBe(source.left);
      expect(q6.rightColumn[shown.answerIndex]).toBe(source.right);
    }

    // No two left items share an answer, and no answer is left unused.
    const used = new Set(q6.pairs.map((pair) => pair.answerIndex));
    expect(used.size).toBe(4);
  });

  it('never offers a distractor that is another pair’s answer', () => {
    const q6 = assembleMatchQuestion(pairs, mulberry32(13));
    const answers = new Set(pairs.map((pair) => pair.right));

    for (const index of q6.distractorIndexes) {
      expect(answers.has(q6.rightColumn[index]!)).toBe(false);
    }
  });

  it('is reproducible from its seed and varies between seeds', () => {
    const one = assembleMatchQuestion(pairs, mulberry32(42));
    const same = assembleMatchQuestion(pairs, mulberry32(42));
    const other = assembleMatchQuestion(pairs, mulberry32(99));

    expect(same).toEqual(one);
    expect(other).not.toEqual(one);
  });
});
