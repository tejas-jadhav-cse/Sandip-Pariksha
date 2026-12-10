import {describe, expect, it} from 'vitest';
import {hashId, mulberry32, shuffle, streamRng} from '../../lib/engine/random';
import {
  type PaperItemRef,
  type ViewableQuestion,
  buildPaperView,
  choiceOptions,
  matchRightColumn,
  optionOrder,
  pairDistractors,
  toCanonicalIndex,
  toCanonicalIndexes,
  toDisplayIndex,
  toDisplayIndexes,
} from '../../lib/engine/view';

/**
 * Shuffling and the way back (spec §8.2, §8.3).
 *
 * Nothing about the display order is stored — only `Attempt.shuffleSeed` — so
 * every one of these is really the same test: the same seed must give the same
 * paper tomorrow, on another process, after a reconnect, and an answer that
 * arrives as "the student ticked the second box" has to come back to the index
 * the bank means. Get this wrong and a correct answer is marked wrong.
 */

const SEED = 20261210;

function mcq(id: string, count: number): ViewableQuestion {
  return {
    id,
    type: 'MCQ1',
    body: `Question ${id}`,
    marks: 1,
    codeLanguage: null,
    options: Array.from({length: count}, (_, index) => `option ${index}`),
  };
}

function pair(id: string, left: string, right: string, distractors: string[]): ViewableQuestion {
  return {
    id,
    type: 'MATCH',
    body: left,
    marks: 1,
    codeLanguage: null,
    options: {distractors},
    matchRight: right,
  };
}

function items(...refs: [string, string, number][]): PaperItemRef[] {
  return refs.map(([section, questionId, position]) => ({
    section: section as PaperItemRef['section'],
    position,
    questionId,
    orGroup: null,
  }));
}

describe('the generator', () => {
  it('gives the same sequence for the same seed, and a different one otherwise', () => {
    const a = Array.from({length: 8}, mulberry32(42));
    const b = Array.from({length: 8}, mulberry32(42));
    const c = Array.from({length: 8}, mulberry32(43));

    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('shuffles without losing or duplicating anything', () => {
    const input = Array.from({length: 30}, (_, index) => index);
    const out = shuffle(input, mulberry32(7));

    expect([...out].sort((x, y) => x - y)).toEqual(input);
    expect(out).not.toEqual(input);
    expect(input[0]).toBe(0); // the input is left alone
  });

  it('gives each part of a paper its own stream', () => {
    // Q1's order must not fall out of Q2's, or every paper with the same seed
    // would shuffle its sections in lockstep.
    const one = shuffle([1, 2, 3, 4, 5, 6], streamRng(SEED, 'section:Q1'));
    const two = shuffle([1, 2, 3, 4, 5, 6], streamRng(SEED, 'section:Q2'));
    expect(one).not.toEqual(two);
    expect(shuffle([1, 2, 3, 4, 5, 6], streamRng(SEED, 'section:Q1'))).toEqual(one);
  });

  it('hashes ids to different numbers', () => {
    expect(hashId('abc')).toBe(hashId('abc'));
    expect(hashId('abc')).not.toBe(hashId('abd'));
    expect(hashId('')).toBeGreaterThan(0);
  });
});

describe('option order', () => {
  it('is a permutation of the canonical indexes', () => {
    const order = optionOrder(SEED, 'q1', 5);
    expect([...order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
  });

  it('depends on the question, not just the seed', () => {
    expect(optionOrder(SEED, 'q1', 5)).not.toEqual(optionOrder(SEED, 'q2', 5));
  });

  it('can be recomputed from the seed alone, without the paper around it', () => {
    expect(optionOrder(SEED, 'q1', 5)).toEqual(optionOrder(SEED, 'q1', 5));
  });

  it('is empty when there is nothing to order', () => {
    expect(optionOrder(SEED, 'q1', 0)).toEqual([]);
  });
});

describe('mapping an answer back', () => {
  it('turns the box a student ticked into the index the bank means', () => {
    const order = optionOrder(SEED, 'q1', 4);
    // Whatever the shuffle did, display position 2 holds canonical `order[2]`.
    expect(toCanonicalIndex(order, 2)).toBe(order[2]);
  });

  it('maps a multi-select answer and sorts it, so stored answers compare', () => {
    const order = optionOrder(SEED, 'q4', 5);
    const picked = [3, 1];
    const canonical = toCanonicalIndexes(order, picked);

    expect(canonical).toEqual([order[1]!, order[3]!].sort((a, b) => a - b));
    expect(toCanonicalIndexes(order, [1, 3])).toEqual(canonical);
  });

  it('round-trips: showing an option and reading it back gives the same text', () => {
    const question = mcq('q7', 6);
    const canonical = choiceOptions(question)!;
    const order = optionOrder(SEED, question.id, canonical.length);
    const shown = order.map((index) => canonical[index]!);

    for (let display = 0; display < shown.length; display += 1) {
      expect(canonical[toCanonicalIndex(order, display)!]).toBe(shown[display]);
    }
  });

  it('puts a stored answer back under the option the student clicked', () => {
    const order = optionOrder(SEED, 'q4', 5);
    const picked = [3, 1];
    const canonical = toCanonicalIndexes(order, picked);

    // A refresh mid-exam has to tick the same two boxes again (spec §8.2).
    expect(toDisplayIndexes(order, canonical)).toEqual([...picked].sort((a, b) => a - b));
    expect(toDisplayIndex(order, toCanonicalIndex(order, 2)!)).toBe(2);
  });

  it('drops a stored index that is no longer on the screen', () => {
    const order = optionOrder(SEED, 'q1', 3);
    expect(toDisplayIndexes(order, [99])).toEqual([]);
    expect(toDisplayIndex(order, 99)).toBeNull();
  });

  it('drops an index that was never on the screen', () => {
    const order = optionOrder(SEED, 'q1', 3);
    expect(toCanonicalIndexes(order, [0, 99])).toEqual([order[0]!]);
    expect(toCanonicalIndex(order, 99)).toBeNull();
  });
});

describe('the paper a student sees', () => {
  const bank = [mcq('a', 4), mcq('b', 4), mcq('c', 4), mcq('d', 4), mcq('e', 4)];
  const paper = items(
    ['Q3', 'a', 1],
    ['Q3', 'b', 2],
    ['Q3', 'c', 3],
    ['Q3', 'd', 4],
    ['Q3', 'e', 5],
  );

  it('is the same paper every time it is rebuilt from the seed', () => {
    const first = buildPaperView(SEED, paper, bank);
    const again = buildPaperView(SEED, paper, bank);
    expect(again).toEqual(first);
  });

  it('is a different paper for a different attempt', () => {
    const mine = buildPaperView(SEED, paper, bank);
    const theirs = buildPaperView(SEED + 1, paper, bank);
    expect(theirs).not.toEqual(mine);
  });

  it('shuffles the questions inside a section without losing one', () => {
    const [section] = buildPaperView(SEED, paper, bank);
    expect(section?.questions.map((question) => question.questionId).sort()).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
    expect(section?.questions.map((question) => question.number)).toEqual([1, 2, 3, 4, 5]);
  });

  it('keeps the board section order, whatever order the items arrive in', () => {
    const mixed = items(['Q4', 'b', 1], ['Q1', 'a', 1], ['Q3', 'c', 1]);
    const sections = buildPaperView(SEED, mixed, [mcq('a', 3), mcq('b', 3), mcq('c', 3)]);
    expect(sections.map((section) => section.code)).toEqual(['Q1', 'Q3', 'Q4']);
  });

  it('leaves the Q8 alternatives side by side', () => {
    const code: ViewableQuestion[] = ['one', 'two'].map((id) => ({
      id,
      type: 'CODE',
      body: `Write ${id}`,
      marks: 5,
      codeLanguage: 'HTML',
      options: null,
    }));
    const q8 = items(['Q8A', 'one', 1], ['Q8A', 'two', 2]);

    // Shuffling them apart would separate "Option 1" from "OR · Option 2".
    for (const seed of [1, 2, 3, 99, 12345]) {
      const [section] = buildPaperView(seed, q8, code);
      expect(section?.questions.map((question) => question.questionId)).toEqual(['one', 'two']);
    }
  });

  it('never sends an answer key to the browser', () => {
    const [section] = buildPaperView(SEED, paper, bank);
    const serialised = JSON.stringify(section);
    expect(serialised).not.toContain('answerKey');
    expect(serialised).not.toContain('matchRight');
  });
});

describe('the Q6 question', () => {
  const pairs = [
    pair('p1', '<img>', 'image', ['video']),
    pair('p2', '<audio>', 'sound', ['form']),
    pair('p3', '<table>', 'table', ['heading']),
    pair('p4', '<ul>', 'list', ['paragraph']),
  ];
  const paper = items(['Q6', 'p1', 1], ['Q6', 'p2', 2], ['Q6', 'p3', 3], ['Q6', 'p4', 4]);

  it('collapses four bank pairs into the one question the board prints', () => {
    const [section] = buildPaperView(SEED, paper, pairs);

    expect(section?.questions).toHaveLength(1);
    expect(section?.questions[0]?.pairs).toHaveLength(4);
    expect(section?.questions[0]?.marks).toBe(4);
  });

  it('faces four left items with five right ones', () => {
    const [section] = buildPaperView(SEED, paper, pairs);
    // The fifth stops the last pair being got by elimination (spec §2.1).
    expect(section?.questions[0]?.rightColumn).toHaveLength(5);
  });

  it('never offers another pair’s answer as the spare item', () => {
    // These pairs' distractors are each other's answers, so there is nothing
    // safe to add: two left items sharing a right item would make the question
    // unanswerable. Four against four is the honest outcome.
    const circular = [
      pair('p1', '<img>', 'image', ['sound']),
      pair('p2', '<audio>', 'sound', ['image']),
    ];
    const column = matchRightColumn(SEED, items(['Q6', 'p1', 1], ['Q6', 'p2', 2]), circular);

    expect([...column].sort()).toEqual(['image', 'sound']);
  });

  it('builds the same right column from the seed when one answer comes back', () => {
    const [section] = buildPaperView(SEED, paper, pairs);
    expect(matchRightColumn(SEED, paper, pairs)).toEqual(section?.questions[0]?.rightColumn);
  });

  it('shuffles the right column differently for a different attempt', () => {
    expect(matchRightColumn(SEED, paper, pairs)).not.toEqual(
      matchRightColumn(SEED + 7, paper, pairs),
    );
  });

  it('reads a pair’s spare right-column items off the question', () => {
    expect(pairDistractors(pairs[0]!)).toEqual(['video']);
    expect(pairDistractors(mcq('q', 3))).toEqual([]);
    expect(choiceOptions(pairs[0]!)).toBeNull();
  });

  it('gives nothing back when the paper has no Q6 at all', () => {
    expect(matchRightColumn(SEED, [], [])).toEqual([]);
  });
});
