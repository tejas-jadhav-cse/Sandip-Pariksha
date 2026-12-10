import {describe, expect, it} from 'vitest';
import {
  type Blueprint,
  type BlueprintSection,
  type SectionCode,
  questionsForCell,
} from '../../lib/engine/blueprint';
import {
  type BankQuestion,
  CHAPTER_TEST_MATCH,
  generateChapterTest,
  generateConceptTest,
  generateCustomMock,
  generateFullMock,
  generateMistakesPractice,
  generateQuickTest,
  leastSeenFirst,
  partPaperDuration,
  summariseCustomMock,
} from '../../lib/engine/paper';
import {mulberry32} from '../../lib/engine/random';
import {COMMERCE_BLUEPRINT, SCIENCE_BLUEPRINT} from '../../prisma/seed/blueprints';

/**
 * The paper generator (spec §8.1).
 *
 * The thing worth defending here is that a generated mock is the board's paper
 * and not an approximation of it. A cell that comes up one question short has
 * to be reported, not quietly skipped: a student who practises on 74 marks and
 * sits 80 finds out in February. So most of these tests count cells.
 */

const BLUEPRINTS: [string, Blueprint][] = [
  ['XII Science', SCIENCE_BLUEPRINT],
  ['XII Commerce', COMMERCE_BLUEPRINT],
];

/** A bank id carries its own cell, so a generated paper can be counted by cell. */
function bankId(chapterCode: string, section: SectionCode, index: number): string {
  return `${chapterCode}|${section}|${index}`;
}

function cellOf(questionId: string): {chapterCode: string; section: SectionCode} {
  const [chapterCode, section] = questionId.split('|');
  return {chapterCode: chapterCode!, section: section! as SectionCode};
}

/** Marks one bank question of a section carries: a Q6 pair is worth 1 (D-16). */
function marksOf(section: BlueprintSection): number {
  return section.code === 'Q6' ? 1 : section.marksEach;
}

/** How many questions a full mock needs from one cell, OR options included. */
function cellNeed(blueprint: Blueprint, section: BlueprintSection, chapterCode: string): number {
  const base = blueprint.matrix[chapterCode]?.[section.code] ?? 0;
  const optional = blueprint.optionalMatrix[chapterCode]?.[section.code] ?? 0;
  return questionsForCell(section, base + optional);
}

/**
 * A bank with `copies` times what every cell of the blueprint asks for.
 *
 * `copies: 1` is the exactly-enough bank the short-cell tests then eat into.
 */
function buildBank(blueprint: Blueprint, copies = 3): BankQuestion[] {
  const bank: BankQuestion[] = [];

  for (const section of blueprint.sections) {
    for (const chapterCode of Object.keys(blueprint.matrix)) {
      const need = cellNeed(blueprint, section, chapterCode);
      for (let index = 0; index < need * copies; index += 1) {
        bank.push({
          id: bankId(chapterCode, section.code, index),
          chapterCode,
          conceptId: `${chapterCode}.${index % 3}`,
          type: section.type,
          codeLanguage: section.type === 'CODE' ? section.language : null,
          marks: marksOf(section),
          seenCount: 0,
        });
      }
    }
  }

  return bank;
}

/**
 * Counts the paper by cell: the chapter the question came from against the
 * section it was printed in.
 *
 * Those two are not always the cell it was built for. Commerce writes both Q8
 * parts in HTML (spec §2.4), so one of its code questions can fill either —
 * what matters is that each cell ends up with the right number in it.
 */
function countByCell(items: readonly {section: SectionCode; questionId: string}[]) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = `${cellOf(item.questionId).chapterCode}|${item.section}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

describe('a full mock', () => {
  it.each(BLUEPRINTS)('%s fills every blueprint cell exactly', (_name, blueprint) => {
    const result = generateFullMock(blueprint, buildBank(blueprint), mulberry32(7));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const counts = countByCell(result.paper.items);

    for (const section of blueprint.sections) {
      for (const chapterCode of Object.keys(blueprint.matrix)) {
        const need = cellNeed(blueprint, section, chapterCode);
        expect(counts.get(`${chapterCode}|${section.code}`) ?? 0).toBe(need);
      }
    }
  });

  it.each(BLUEPRINTS)('%s prints the board section counts', (_name, blueprint) => {
    const result = generateFullMock(blueprint, buildBank(blueprint), mulberry32(11));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const perSection = new Map<SectionCode, number>();
    for (const item of result.paper.items) {
      perSection.set(item.section, (perSection.get(item.section) ?? 0) + 1);
    }

    // Spec §2.1: ten, ten, ten, ten two-markers, two three-markers, four
    // pairs, eight short answers for five, and two options in each Q8 part.
    expect(Object.fromEntries(perSection)).toEqual({
      Q1: 10,
      Q2: 10,
      Q3: 10,
      Q4: 10,
      Q5: 2,
      Q6: 4,
      Q7: 8,
      Q8A: 2,
      Q8B: 2,
    });
  });

  it.each(BLUEPRINTS)('%s uses no question twice', (_name, blueprint) => {
    const result = generateFullMock(blueprint, buildBank(blueprint), mulberry32(3));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const ids = result.paper.items.map((item) => item.questionId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is worth the board total and the board duration, not the sum of what it prints', () => {
    const result = generateFullMock(SCIENCE_BLUEPRINT, buildBank(SCIENCE_BLUEPRINT), mulberry32(1));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // 96 marks are offered; 80 are counted (spec §2.1, "80 + 16").
    expect(result.paper.totalMarks).toBe(80);
    expect(result.paper.durationMin).toBe(150);
  });

  it('numbers each section from one, with no gaps', () => {
    const result = generateFullMock(SCIENCE_BLUEPRINT, buildBank(SCIENCE_BLUEPRINT), mulberry32(5));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const bySection = new Map<SectionCode, number[]>();
    for (const item of result.paper.items) {
      bySection.set(item.section, [...(bySection.get(item.section) ?? []), item.position]);
    }
    for (const positions of bySection.values()) {
      expect([...positions].sort((a, b) => a - b)).toEqual(positions.map((_, index) => index + 1));
    }
  });

  it('groups the Q8 alternatives so each part is one OR choice', () => {
    const result = generateFullMock(SCIENCE_BLUEPRINT, buildBank(SCIENCE_BLUEPRINT), mulberry32(9));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const q8a = result.paper.items.filter((item) => item.section === 'Q8A');
    const q8b = result.paper.items.filter((item) => item.section === 'Q8B');
    expect(q8a.map((item) => item.orGroup)).toEqual([1, 1]);
    expect(q8b.map((item) => item.orGroup)).toEqual([2, 2]);
    expect(result.paper.items.filter((item) => item.section === 'Q1')[0]?.orGroup).toBeNull();
  });

  it('takes a Q8 question only in the language its part is written in', () => {
    // Science Q8B is JavaScript (spec §2.3). An HTML-only bank cannot fill it.
    const bank = buildBank(SCIENCE_BLUEPRINT).map((question) =>
      question.type === 'CODE' ? {...question, codeLanguage: 'HTML'} : question,
    );
    const result = generateFullMock(SCIENCE_BLUEPRINT, bank, mulberry32(2));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.shortCells).toEqual([{chapterCode: 'SCI-3', section: 'Q8B', need: 2, have: 0}]);
  });
});

describe('a thin bank', () => {
  it('refuses the paper and names every cell that is short, not just the first', () => {
    const exact = buildBank(SCIENCE_BLUEPRINT, 1);
    const thin = exact.filter((question) => {
      const {chapterCode, section} = cellOf(question.id);
      if (chapterCode === 'SCI-5' && section === 'Q4') return false;
      return !(question.id === bankId('SCI-2', 'Q1', 1));
    });

    const result = generateFullMock(SCIENCE_BLUEPRINT, thin, mulberry32(4));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.shortCells).toEqual([
      {chapterCode: 'SCI-2', section: 'Q1', need: 2, have: 1},
      {chapterCode: 'SCI-5', section: 'Q4', need: 2, have: 0},
    ]);
  });

  it('counts what a cell can still draw on, not the whole bank', () => {
    // Science Q8A is HTML in chapter 1 only, and chapter 1 needs two of them.
    const bank = buildBank(SCIENCE_BLUEPRINT).filter(
      (question) => question.id !== bankId('SCI-1', 'Q8A', 0),
    );
    const result = generateFullMock(SCIENCE_BLUEPRINT, bank, mulberry32(6));
    expect(result.ok).toBe(true);

    const bare = buildBank(SCIENCE_BLUEPRINT, 1).filter(
      (question) => question.id !== bankId('SCI-1', 'Q8A', 0),
    );
    const refused = generateFullMock(SCIENCE_BLUEPRINT, bare, mulberry32(6));
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.shortCells).toEqual([{chapterCode: 'SCI-1', section: 'Q8A', need: 2, have: 1}]);
  });
});

describe('least-seen-first selection', () => {
  const pool = (seen: readonly number[]): BankQuestion[] =>
    seen.map((seenCount, index) => ({
      id: `q${index}`,
      chapterCode: 'SCI-1',
      conceptId: 'c1',
      type: 'FIB' as const,
      codeLanguage: null,
      marks: 1,
      seenCount,
    }));

  it('hands out what the student has met least often', () => {
    const chosen = leastSeenFirst(pool([4, 0, 2, 0, 9]), 2, mulberry32(1));
    expect(chosen.map((question) => question.seenCount)).toEqual([0, 0]);
  });

  it('falls back to the ones they have seen when the fresh ones run out', () => {
    const chosen = leastSeenFirst(pool([4, 0, 2, 0, 9]), 4, mulberry32(1));
    expect(chosen.map((question) => question.seenCount)).toEqual([0, 0, 2, 4]);
  });

  it('breaks ties with the attempt seed, so two students get different papers', () => {
    const wide = pool(Array.from({length: 12}, () => 0));
    const first = leastSeenFirst(wide, 5, mulberry32(1)).map((question) => question.id);
    const second = leastSeenFirst(wide, 5, mulberry32(2)).map((question) => question.id);
    const again = leastSeenFirst(wide, 5, mulberry32(1)).map((question) => question.id);

    expect(first).not.toEqual(second);
    expect(again).toEqual(first);
  });

  it('gives back nothing when nothing is asked for', () => {
    expect(leastSeenFirst(pool([0, 0]), 0, mulberry32(1))).toEqual([]);
  });
});

describe('a custom mock', () => {
  it('keeps the chapters a student ticked, in board proportion', () => {
    const result = generateCustomMock(
      SCIENCE_BLUEPRINT,
      buildBank(SCIENCE_BLUEPRINT),
      {chapterCodes: ['SCI-1', 'SCI-3']},
      mulberry32(8),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const chapters = new Set(result.paper.items.map((item) => cellOf(item.questionId).chapterCode));
    expect([...chapters].sort()).toEqual(['SCI-1', 'SCI-3']);

    // Spec §2.3: chapter 1 carries 20 marks, chapter 3 carries 15.
    expect(result.paper.totalMarks).toBe(35);
  });

  it('times itself off the board clock, rounded up to five minutes', () => {
    // 150 × 35 / 80 = 65.625 minutes, which rounds up to 70.
    const result = generateCustomMock(
      SCIENCE_BLUEPRINT,
      buildBank(SCIENCE_BLUEPRINT),
      {chapterCodes: ['SCI-1', 'SCI-3']},
      mulberry32(8),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.paper.durationMin).toBe(70);
  });

  it('offers no OR options: a shorter paper, not a shorter board paper', () => {
    const result = generateCustomMock(
      SCIENCE_BLUEPRINT,
      buildBank(SCIENCE_BLUEPRINT),
      {chapterCodes: ['SCI-1']},
      mulberry32(8),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Chapter 1 supplies 5 base and 5 optional Q8A marks; only the base one
    // is printed, so there is one code question and no alternative.
    expect(result.paper.items.filter((item) => item.section === 'Q8A')).toHaveLength(1);
  });

  it('keeps only the sections asked for', () => {
    const result = generateCustomMock(
      SCIENCE_BLUEPRINT,
      buildBank(SCIENCE_BLUEPRINT),
      {chapterCodes: ['SCI-1', 'SCI-3'], sections: ['Q1', 'Q2']},
      mulberry32(8),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(new Set(result.paper.items.map((item) => item.section))).toEqual(new Set(['Q1', 'Q2']));
    expect(result.paper.totalMarks).toBe(2 + 1 + 2 + 2);
  });

  it('is refused rather than shrunk when a chosen chapter is short', () => {
    const bank = buildBank(SCIENCE_BLUEPRINT, 1).filter(
      (question) => cellOf(question.id).section !== 'Q5',
    );
    const result = generateCustomMock(
      SCIENCE_BLUEPRINT,
      bank,
      {chapterCodes: ['SCI-1']},
      mulberry32(8),
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.shortCells).toEqual([{chapterCode: 'SCI-1', section: 'Q5', need: 1, have: 0}]);
  });
});

describe('the custom-mock summary', () => {
  it.each(BLUEPRINTS)('%s agrees with the paper it then builds', (_name, blueprint) => {
    const chapterCodes = Object.keys(blueprint.matrix).slice(0, 3);
    const summary = summariseCustomMock(blueprint, chapterCodes);
    const result = generateCustomMock(
      blueprint,
      buildBank(blueprint),
      {chapterCodes},
      mulberry32(12),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(summary.totalMarks).toBe(result.paper.totalMarks);
    expect(summary.totalQuestions).toBe(result.paper.items.length);
    expect(summary.durationMin).toBe(result.paper.durationMin);
  });

  it('comes to the whole board paper when every chapter is ticked', () => {
    const summary = summariseCustomMock(SCIENCE_BLUEPRINT, Object.keys(SCIENCE_BLUEPRINT.matrix));
    expect(summary.totalMarks).toBe(80);
    expect(summary.durationMin).toBe(150);
  });

  it('is empty, and costs no minutes, before a chapter is ticked', () => {
    const summary = summariseCustomMock(SCIENCE_BLUEPRINT, []);
    expect(summary.totalMarks).toBe(0);
    expect(summary.totalQuestions).toBe(0);
    expect(summary.durationMin).toBe(0);
  });
});

describe('part-paper duration', () => {
  it('never drops below a quarter of an hour', () => {
    expect(partPaperDuration(SCIENCE_BLUEPRINT, 4)).toBe(15);
    expect(partPaperDuration(SCIENCE_BLUEPRINT, 1)).toBe(15);
  });

  it('rounds up to the next five minutes', () => {
    // 150 × 20 / 80 = 37.5 → 40.
    expect(partPaperDuration(SCIENCE_BLUEPRINT, 20)).toBe(40);
    // 150 × 40 / 80 = 75 exactly, and stays there.
    expect(partPaperDuration(SCIENCE_BLUEPRINT, 40)).toBe(75);
  });

  it('is nothing at all for an empty paper', () => {
    expect(partPaperDuration(SCIENCE_BLUEPRINT, 0)).toBe(0);
  });
});

describe('a chapter test', () => {
  it('is untimed and objective only', () => {
    const result = generateChapterTest(
      SCIENCE_BLUEPRINT,
      buildBank(SCIENCE_BLUEPRINT),
      'SCI-1',
      mulberry32(13),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.paper.durationMin).toBeNull();
    expect(new Set(result.paper.items.map((item) => item.section))).toEqual(
      new Set(['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6']),
    );
    // Chapter 1's Q1–Q5 marks are 2 + 1 + 2 + 6 + 3 = 14; Q6 is whatever the
    // chapter's own pairs come to, up to four (D-48). The bank holds three.
    expect(result.paper.items.filter((item) => item.section === 'Q6')).toHaveLength(3);
    expect(result.paper.totalMarks).toBe(17);
  });

  it('builds its match question from up to four of its own pairs', () => {
    const bank = buildBank(SCIENCE_BLUEPRINT, 9); // nine Q6 pairs in chapter 1
    const result = generateChapterTest(SCIENCE_BLUEPRINT, bank, 'SCI-1', mulberry32(31));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.paper.items.filter((item) => item.section === 'Q6')).toHaveLength(
      CHAPTER_TEST_MATCH.max,
    );
  });

  it('leaves Q6 out when the chapter has fewer than two pairs', () => {
    const bank = buildBank(SCIENCE_BLUEPRINT).filter((question) => {
      const {chapterCode, section} = cellOf(question.id);
      // One pair left in chapter 1: a two-item match is barely a question.
      return !(chapterCode === 'SCI-1' && section === 'Q6') || question.id.endsWith('|0');
    });
    const result = generateChapterTest(SCIENCE_BLUEPRINT, bank, 'SCI-1', mulberry32(32));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.paper.items.filter((item) => item.section === 'Q6')).toHaveLength(0);
    expect(result.paper.totalMarks).toBe(14);
  });

  it('never refuses a chapter test for want of pairs', () => {
    const bank = buildBank(SCIENCE_BLUEPRINT).filter(
      (question) => cellOf(question.id).section !== 'Q6',
    );
    const result = generateChapterTest(SCIENCE_BLUEPRINT, bank, 'SCI-1', mulberry32(33));

    // The blueprint sections still have to be filled exactly; Q6 does not.
    expect(result.ok).toBe(true);
  });

  it('still fills Q6 from the blueprint in a full mock', () => {
    const result = generateFullMock(
      SCIENCE_BLUEPRINT,
      buildBank(SCIENCE_BLUEPRINT),
      mulberry32(34),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // One pair per chapter that supplies one, four in all (spec §2.3).
    expect(result.paper.items.filter((item) => item.section === 'Q6')).toHaveLength(4);
  });

  it('draws on nothing but its own chapter', () => {
    const result = generateChapterTest(
      COMMERCE_BLUEPRINT,
      buildBank(COMMERCE_BLUEPRINT),
      'COM-3',
      mulberry32(14),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const item of result.paper.items) {
      expect(cellOf(item.questionId).chapterCode).toBe('COM-3');
    }
  });
});

describe('the loose practice kinds', () => {
  const concept = (conceptId: string, count: number, type: BankQuestion['type'] = 'FIB') =>
    Array.from({length: count}, (_, index) => ({
      id: `${conceptId}-${type}-${index}`,
      chapterCode: 'SCI-1',
      conceptId,
      type,
      codeLanguage: null,
      marks: 1,
      seenCount: 0,
    }));

  it('a quick test is five questions from the one concept', () => {
    const bank = [...concept('c1', 9), ...concept('c2', 9)];
    const result = generateQuickTest(bank, 'c1', mulberry32(21));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.paper.items).toHaveLength(5);
    expect(result.paper.durationMin).toBeNull();
  });

  it('a quick test leaves out what a teacher has to mark', () => {
    const bank = [...concept('c1', 2), ...concept('c1', 4, 'SHORT'), ...concept('c1', 4, 'CODE')];
    const result = generateQuickTest(bank, 'c1', mulberry32(22));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Instant feedback is the point of a quick test; Q7 and Q8 have none.
    expect(result.paper.items).toHaveLength(2);
    expect(result.paper.items.every((item) => item.section === 'Q1')).toBe(true);
  });

  it('a thin concept gives what it has rather than nothing at all (D-44)', () => {
    const result = generateQuickTest(concept('c1', 3), 'c1', mulberry32(23));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.paper.items).toHaveLength(3);
    // The screen can still say "3 of the 5 we wanted".
    expect(result.paper.requested).toBe(5);
  });

  it('a concept test spreads across the concepts rather than raiding one', () => {
    const bank = [...concept('c1', 20), ...concept('c2', 20), ...concept('c3', 20)];
    const result = generateConceptTest(bank, ['c1', 'c2', 'c3'], mulberry32(24));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.paper.items).toHaveLength(10);

    const perConcept = new Map<string, number>();
    for (const item of result.paper.items) {
      const conceptId = item.questionId.split('-')[0]!;
      perConcept.set(conceptId, (perConcept.get(conceptId) ?? 0) + 1);
    }
    // Ten over three concepts: four, three and three, never seven and three.
    expect([...perConcept.values()].sort()).toEqual([3, 3, 4]);
  });

  it('a concept test keeps going when one concept runs dry', () => {
    const bank = [...concept('c1', 1), ...concept('c2', 20)];
    const result = generateConceptTest(bank, ['c1', 'c2'], mulberry32(25));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.paper.items).toHaveLength(10);
  });

  it('mistakes practice keeps the order it was handed and drops repeats', () => {
    const wrong = concept('c1', 3);
    const result = generateMistakesPractice([...wrong, wrong[0]!], null);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.paper.items.map((item) => item.questionId)).toEqual(
      wrong.map((question) => question.id),
    );
  });

  it('mistakes practice stops at twenty', () => {
    const result = generateMistakesPractice(concept('c1', 31), null);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.paper.items).toHaveLength(20);
  });

  it('files a code question under the Q8 part its language belongs to', () => {
    const js: BankQuestion = {
      id: 'js-1',
      chapterCode: 'SCI-3',
      conceptId: 'c1',
      type: 'CODE',
      codeLanguage: 'JS',
      marks: 5,
      seenCount: 0,
    };
    const result = generateMistakesPractice([js], SCIENCE_BLUEPRINT);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Science writes JavaScript in Q8B and HTML in Q8A (spec §2.3).
    expect(result.paper.items[0]?.section).toBe('Q8B');
  });
});
