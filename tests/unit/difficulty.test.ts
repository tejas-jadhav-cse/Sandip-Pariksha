import {describe, expect, it} from 'vitest';
import type {Blueprint} from '../../lib/engine/blueprint';
import {
  DEFAULT_MIX,
  DIFFICULTIES,
  type Difficulty,
  type DifficultyCounts,
  type DifficultyMix,
  isMix,
  questionsPerLevel,
  sameMix,
  setShare,
} from '../../lib/engine/difficulty';
import {
  type BankQuestion,
  type PaperRecipe,
  type SectionCounts,
  fullPaperCells,
  generateCustomMock,
  generateFromRecipe,
  generateFullMock,
  summariseRecipe,
} from '../../lib/engine/paper';
import {mulberry32} from '../../lib/engine/random';
import {COMMERCE_BLUEPRINT, SCIENCE_BLUEPRINT} from '../../prisma/seed/blueprints';

/** The difficulty mix of a generated paper (D-171). */

const mix = (EASY: number, MEDIUM: number, HARD: number): DifficultyMix => ({EASY, MEDIUM, HARD});
const sum = (counts: DifficultyCounts) => DIFFICULTIES.reduce((n, level) => n + counts[level], 0);

describe('setting the percentages', () => {
  const start = {mix: DEFAULT_MIX, set: [] as Difficulty[]};

  it('splits what is left between the other two when one is set', () => {
    expect(setShare(start, 'EASY', 30).mix).toEqual(mix(30, 35, 35));
    expect(setShare(start, 'HARD', 25).mix).toEqual(mix(38, 37, 25));
  });

  it('gives the third what remains once a second is set', () => {
    const first = setShare(start, 'EASY', 30);
    expect(setShare(first, 'MEDIUM', 50).mix).toEqual(mix(30, 50, 20));
    expect(setShare(first, 'HARD', 10).mix).toEqual(mix(30, 60, 10));
  });

  it('keeps the two set last when the third is changed', () => {
    const two = setShare(setShare(start, 'EASY', 30), 'MEDIUM', 50);
    expect(setShare(two, 'HARD', 40).mix).toEqual(mix(10, 50, 40));
  });

  it('can correct the same one twice without losing the other', () => {
    const two = setShare(setShare(start, 'EASY', 30), 'MEDIUM', 50);
    expect(setShare(two, 'MEDIUM', 60).mix).toEqual(mix(30, 60, 10));
  });

  it('always adds up to 100, whatever is typed', () => {
    const rng = mulberry32(3);
    let draft = start;
    for (let step = 0; step < 500; step += 1) {
      const level = DIFFICULTIES[Math.floor(rng() * 3)]!;
      draft = setShare(draft, level, Math.floor(rng() * 140) - 20);
      expect(isMix(draft.mix)).toBe(true);
    }
  });
});

describe('the mix as question counts', () => {
  it('adds up to the paper, with leftovers to the largest remainders', () => {
    expect(questionsPerLevel(10, mix(30, 50, 20))).toEqual({EASY: 3, MEDIUM: 5, HARD: 2});
    expect(questionsPerLevel(58, mix(30, 50, 20))).toEqual({EASY: 17, MEDIUM: 29, HARD: 12});
    for (let total = 0; total < 60; total += 1) {
      expect(sum(questionsPerLevel(total, mix(33, 33, 34)))).toBe(total);
    }
  });

  it('knows a mix from something that only looks like one', () => {
    expect(isMix(mix(0, 0, 100))).toBe(true);
    for (const bad of [
      mix(30, 30, 30),
      mix(-10, 60, 50),
      mix(33.3, 33.3, 33.4),
      {EASY: 100},
      null,
    ]) {
      expect(isMix(bad)).toBe(false);
    }
    expect(sameMix(null, null)).toBe(true);
    expect(sameMix(mix(30, 50, 20), null)).toBe(false);
  });
});

/** Every cell's questions, `copies` papers' worth at each level `levels` names. */
function bankFor(
  blueprint: Blueprint,
  copies: number,
  levels: (section: string, chapter: string) => readonly Difficulty[] = () => DIFFICULTIES,
): BankQuestion[] {
  return fullPaperCells(blueprint).flatMap((cell) =>
    levels(cell.section.code, cell.chapterCode).flatMap((difficulty) =>
      Array.from({length: cell.need * copies}, (_, index) => ({
        id: `${cell.section.code}:${cell.chapterCode}:${difficulty}:${index}`,
        chapterCode: cell.chapterCode,
        conceptId: `${cell.chapterCode}.1`,
        type: cell.section.type,
        codeLanguage: cell.section.type === 'CODE' ? cell.section.language : null,
        marks: cell.section.code === 'Q6' ? 1 : cell.section.marksEach,
        difficulty,
        seenCount: 0,
      })),
    ),
  );
}

const cellsOf = (
  bank: readonly BankQuestion[],
  items: readonly {section: string; questionId: string}[],
) => {
  const chapterOf = new Map(bank.map((question) => [question.id, question.chapterCode]));
  const counts: Record<string, number> = {};
  for (const item of items) {
    const key = `${item.section}:${chapterOf.get(item.questionId)}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
};

describe.each([
  ['Science', SCIENCE_BLUEPRINT],
  ['Commerce', COMMERCE_BLUEPRINT],
] as const)('a full paper to a mix · %s', (_name, blueprint) => {
  const pattern = Object.fromEntries(
    fullPaperCells(blueprint).map((cell) => [
      `${cell.section.code}:${cell.chapterCode}`,
      cell.need,
    ]),
  );

  it('meets the mix exactly and never bends the blueprint', () => {
    const bank = bankFor(blueprint, 1);
    for (const wanted of [mix(30, 50, 20), mix(0, 0, 100), mix(100, 0, 0), mix(33, 33, 34)]) {
      const made = generateFullMock(blueprint, bank, mulberry32(7), wanted);
      if (!made.ok) throw new Error('short');
      expect(made.paper.difficulty).toEqual(questionsPerLevel(made.paper.items.length, wanted));
      expect(cellsOf(bank, made.paper.items)).toEqual(pattern);
      expect(new Set(made.paper.items.map((item) => item.questionId)).size).toBe(
        made.paper.items.length,
      );
    }
  });

  it('makes up in other sections for one that has a single level', () => {
    const bank = bankFor(blueprint, 1, (section) =>
      section.startsWith('Q8') || section === 'Q7' ? ['EASY'] : DIFFICULTIES,
    );
    const made = generateFullMock(blueprint, bank, mulberry32(7), mix(30, 50, 20));
    expect(made.ok && made.paper.difficulty).toEqual({EASY: 17, MEDIUM: 29, HARD: 12});
  });

  it('gets as close as the bank allows and reports what it came to', () => {
    const bank = bankFor(blueprint, 1, (section) => (section === 'Q1' ? DIFFICULTIES : ['MEDIUM']));
    const made = generateFullMock(blueprint, bank, mulberry32(7), mix(0, 50, 50));
    expect(made.ok && made.paper.difficulty).toEqual({EASY: 0, MEDIUM: 48, HARD: 10});
  });

  it('spreads the levels differently from draw to draw, even on a bank with no spares', () => {
    const bank = bankFor(blueprint, 1);
    const draw = (seed: number) => {
      const made = generateFullMock(blueprint, bank, mulberry32(seed), mix(30, 50, 20));
      return made.ok ? made.paper.items.map((item) => item.questionId).sort() : null;
    };
    expect(draw(1)).not.toEqual(draw(2));
    expect(draw(1)).toEqual(draw(1));
  });

  it('still refuses a cell the bank cannot fill', () => {
    const bank = bankFor(blueprint, 1).filter((question) => question.type !== 'MCQ3');
    const made = generateFullMock(blueprint, bank, mulberry32(7), DEFAULT_MIX);
    expect(made.ok).toBe(false);
  });
});

describe('a recipe', () => {
  const blueprint = SCIENCE_BLUEPRINT;
  const chapterCodes = Object.keys(blueprint.matrix);
  const bank = bankFor(blueprint, 1);

  it('for every chapter is the board paper, OR options and all', () => {
    const recipe = {chapterCodes, counts: null, shortAttempt: null, mix: DEFAULT_MIX};
    const made = generateFromRecipe(blueprint, bank, recipe, mulberry32(1));
    const summary = summariseRecipe(blueprint, recipe);
    expect(summary).toEqual({marks: 80, questions: 58, durationMin: 150, isFull: true});
    expect(made.ok && [made.paper.totalMarks, made.paper.items.length]).toEqual([80, 58]);
  });

  it('for fewer chapters is a part paper that comes to what the form said', () => {
    const recipe = {
      chapterCodes: chapterCodes.slice(0, 2),
      counts: null,
      shortAttempt: null,
      mix: mix(50, 50, 0),
    };
    const summary = summariseRecipe(blueprint, recipe);
    const made = generateFromRecipe(blueprint, bank, recipe, mulberry32(1));
    if (!made.ok) throw new Error('short');
    expect(made.paper).toMatchObject({
      totalMarks: summary.marks,
      durationMin: summary.durationMin,
      difficulty: questionsPerLevel(summary.questions, recipe.mix),
    });
  });

  describe('with the teacher’s own question counts (D-172)', () => {
    const own = (counts: SectionCounts, rest: Partial<PaperRecipe> = {}): PaperRecipe => ({
      chapterCodes,
      mix: null,
      counts,
      shortAttempt: null,
      ...rest,
    });
    const draw = (recipe: PaperRecipe) => {
      const made = generateFromRecipe(blueprint, bank, recipe, mulberry32(9));
      if (!made.ok) throw new Error(JSON.stringify(made.shortCells));
      const summary = summariseRecipe(blueprint, recipe);
      // What the form promised is what is made.
      expect([made.paper.totalMarks, made.paper.items.length]).toEqual([
        summary.marks,
        summary.questions,
      ]);
      const per: Record<string, number> = {};
      for (const item of made.paper.items) per[item.section] = (per[item.section] ?? 0) + 1;
      return {...made.paper, per};
    };

    it('is four questions of two types, if that is what was asked', () => {
      const paper = draw(own({Q3: 2, Q5: 2}));
      expect(paper.per).toEqual({Q3: 2, Q5: 2});
      expect(paper.totalMarks).toBe(8);
      expect(paper.durationMin).toBe(15);
    });

    it('is only Q1, and more of it than the board prints', () => {
      const paper = draw(own({Q1: 25}));
      expect(paper.per).toEqual({Q1: 25});
      expect(paper.totalMarks).toBe(25);
    });

    it('takes evenly from the chapters chosen', () => {
      const chosen = ['SCI-1', 'SCI-2', 'SCI-5'];
      const paper = draw(own({Q3: 6}, {chapterCodes: chosen}));
      expect(cellsOf(bank, paper.items)).toEqual({'Q3:SCI-1': 2, 'Q3:SCI-2': 2, 'Q3:SCI-5': 2});
    });

    it('meets the difficulty mix too', () => {
      const paper = draw(own({Q1: 10, Q4: 10}, {mix: mix(30, 50, 20)}));
      expect(paper.difficulty).toEqual({EASY: 6, MEDIUM: 10, HARD: 4});
    });

    it('counts every Q7 printed unless told fewer, and one option of a Q8 part', () => {
      expect(draw(own({Q7: 7})).totalMarks).toBe(14);
      expect(draw(own({Q7: 7}, {shortAttempt: 3})).totalMarks).toBe(6);
      const q8 = draw(own({Q8A: 2, Q8B: 1}));
      expect(q8.totalMarks).toBe(10);
      expect(q8.items.map((item) => item.orGroup).sort()).toEqual([1, 1, 2]);
    });

    it('says which type is short, across all the chapters at once', () => {
      const made = generateFromRecipe(blueprint, bank, own({Q1: 2, Q5: 50}), mulberry32(9));
      expect(made).toEqual({
        ok: false,
        shortCells: [{chapterCode: null, section: 'Q5', need: 50, have: 6}],
      });
    });

    it('never gives Commerce the same program in both Q8 parts', () => {
      const commerce = bankFor(COMMERCE_BLUEPRINT, 1);
      const recipe = own(
        {Q8A: 2, Q8B: 2},
        {chapterCodes: Object.keys(COMMERCE_BLUEPRINT.matrix), mix: DEFAULT_MIX},
      );
      const made = generateFromRecipe(COMMERCE_BLUEPRINT, commerce, recipe, mulberry32(4));
      expect(made.ok && new Set(made.paper.items.map((item) => item.questionId)).size).toBe(4);
    });
  });

  it('without a mix draws exactly as it did before', () => {
    const choice = {chapterCodes: chapterCodes.slice(0, 3)};
    expect(generateCustomMock(blueprint, bank, {...choice, mix: null}, mulberry32(5))).toEqual(
      generateCustomMock(blueprint, bank, choice, mulberry32(5)),
    );
  });
});
