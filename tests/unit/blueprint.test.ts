import {describe, expect, it} from 'vitest';
import {
  type Blueprint,
  chapterBoardMarks,
  optionalSectionMarks,
  questionsForCell,
  sectionMarks,
  validateBlueprint,
} from '../../lib/engine/blueprint';
import {COMMERCE_BLUEPRINT, SCIENCE_BLUEPRINT} from '../../prisma/seed/blueprints';

/**
 * The blueprint is the paper's constitution: if its arithmetic drifts, every
 * generated mock is silently wrong. These tests pin the board's own numbers
 * (spec §2.1–2.4) and the rules spec §2.6 says validation must enforce.
 */

const SEEDED: [string, Blueprint][] = [
  ['XII Science', SCIENCE_BLUEPRINT],
  ['XII Commerce', COMMERCE_BLUEPRINT],
];

describe('the seeded blueprints', () => {
  it.each(SEEDED)('%s adds up to exactly 80 marks', (_name, blueprint) => {
    const report = validateBlueprint(blueprint);
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.grandTotal).toBe(80);
  });

  it.each(SEEDED)('%s matches the board section marks', (_name, blueprint) => {
    const {sectionTotals} = validateBlueprint(blueprint);
    expect(sectionTotals).toMatchObject({
      Q1: 10,
      Q2: 10,
      Q3: 10,
      Q4: 20,
      Q5: 6,
      Q6: 4,
      Q7: 10,
      Q8A: 5,
      Q8B: 5,
    });
  });

  it.each(SEEDED)('%s offers 16 optional marks — 6 on Q7, 10 on Q8', (_name, blueprint) => {
    const {optionalTotals} = validateBlueprint(blueprint);
    expect(optionalTotals.Q7).toBe(6);
    expect(optionalTotals.Q8A + optionalTotals.Q8B).toBe(10);
  });

  it('runs Commerce Q8B in HTML, Science Q8B in JavaScript', () => {
    const science = SCIENCE_BLUEPRINT.sections.find((s) => s.code === 'Q8B');
    const commerce = COMMERCE_BLUEPRINT.sections.find((s) => s.code === 'Q8B');
    expect(science).toMatchObject({language: 'JS'});
    expect(commerce).toMatchObject({language: 'HTML'});
  });

  it('weights chapters by the marks they carry', () => {
    // Spec §2.3: Advanced Web Designing is the heaviest Science chapter at 20.
    expect(chapterBoardMarks(SCIENCE_BLUEPRINT, 'SCI-1')).toBe(20);
    expect(chapterBoardMarks(SCIENCE_BLUEPRINT, 'SCI-2')).toBe(10);
    expect(chapterBoardMarks(COMMERCE_BLUEPRINT, 'COM-3')).toBe(15);
    expect(chapterBoardMarks(SCIENCE_BLUEPRINT, 'NOPE')).toBe(0);
  });
});

describe('sectionMarks', () => {
  it('multiplies marks by count for the objective sections', () => {
    const q4 = SCIENCE_BLUEPRINT.sections.find((s) => s.code === 'Q4')!;
    expect(sectionMarks(q4)).toBe(20);
  });

  it('counts Q6 once, not once per pair', () => {
    // The paper shows ONE match question worth 4, made of four 1-mark pairs.
    const q6 = SCIENCE_BLUEPRINT.sections.find((s) => s.code === 'Q6')!;
    expect(sectionMarks(q6)).toBe(4);
  });

  it('counts only the five Q7 answers that are marked', () => {
    const q7 = SCIENCE_BLUEPRINT.sections.find((s) => s.code === 'Q7')!;
    expect(sectionMarks(q7)).toBe(10);
  });

  it('counts one Q8 option, not both', () => {
    const q8a = SCIENCE_BLUEPRINT.sections.find((s) => s.code === 'Q8A')!;
    expect(sectionMarks(q8a)).toBe(5);
  });
});

describe('optionalSectionMarks', () => {
  it('is the three extra Q7 questions', () => {
    const q7 = SCIENCE_BLUEPRINT.sections.find((s) => s.code === 'Q7')!;
    expect(optionalSectionMarks(q7)).toBe(6);
  });

  it('is the second Q8 option', () => {
    const q8b = SCIENCE_BLUEPRINT.sections.find((s) => s.code === 'Q8B')!;
    expect(optionalSectionMarks(q8b)).toBe(5);
  });

  it('is zero for sections with no choice', () => {
    for (const code of ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6']) {
      const section = SCIENCE_BLUEPRINT.sections.find((s) => s.code === code)!;
      expect(optionalSectionMarks(section)).toBe(0);
    }
  });
});

describe('questionsForCell', () => {
  const section = (code: string) => SCIENCE_BLUEPRINT.sections.find((s) => s.code === code)!;

  it('divides marks by marks-per-question', () => {
    // SCI-1 carries 6 of Q4's marks; Q4 questions are worth 2 each.
    expect(questionsForCell(section('Q4'), 6)).toBe(3);
    expect(questionsForCell(section('Q5'), 3)).toBe(1);
    expect(questionsForCell(section('Q1'), 2)).toBe(2);
  });

  it('reads a Q6 cell as a count of pairs (D-16)', () => {
    // One mark in the Q6 column means one pair from that chapter — one bank
    // item — not a quarter of a question.
    expect(questionsForCell(section('Q6'), 1)).toBe(1);
    expect(questionsForCell(section('Q6'), 4)).toBe(4);
  });

  it('is zero for an empty cell', () => {
    expect(questionsForCell(section('Q4'), 0)).toBe(0);
  });
});

describe('validateBlueprint rejects', () => {
  function broken(mutate: (b: Blueprint) => void): Blueprint {
    const copy = structuredClone(SCIENCE_BLUEPRINT);
    mutate(copy);
    return copy;
  }

  it('a section column that does not reach its marks', () => {
    const report = validateBlueprint(broken((b) => (b.matrix['SCI-1']!.Q1 = 1)));
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.section === 'Q1' && /supply 9/.test(i.message))).toBe(true);
    // The screen translates the code with its values (UI review).
    expect(report.issues).toContainEqual(
      expect.objectContaining({
        code: 'sectionShort',
        values: {section: 'Q1', target: 10, supplied: 9},
      }),
    );
  });

  it('a paper that no longer totals 80', () => {
    const report = validateBlueprint(broken((b) => (b.matrix['SCI-5']!.Q2 = 4)));
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => /totals 81 marks/.test(i.message))).toBe(true);
    expect(report.issues).toContainEqual(
      expect.objectContaining({code: 'total', values: {total: 81, target: 80}}),
    );
  });

  it('a cell that is not a whole number of questions', () => {
    // 5 marks of 2-mark questions is two and a half questions.
    const report = validateBlueprint(
      broken((b) => {
        b.matrix['SCI-1']!.Q4 = 5;
        b.matrix['SCI-2']!.Q4 = 3;
      }),
    );
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => /not a whole number/.test(i.message))).toBe(true);
  });

  it('a missing section', () => {
    const report = validateBlueprint(
      broken((b) => {
        b.sections = b.sections.filter((s) => s.code !== 'Q5');
      }),
    );
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.message === 'Section Q5 is missing.')).toBe(true);
  });

  it('a column that is not a section at all', () => {
    const report = validateBlueprint(
      broken((b) => {
        (b.matrix['SCI-1'] as Record<string, number>).Q9 = 0;
      }),
    );
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => /column "Q9"/.test(i.message))).toBe(true);
  });

  it('negative marks', () => {
    const report = validateBlueprint(
      broken((b) => {
        b.matrix['SCI-1']!.Q1 = -1;
        b.matrix['SCI-2']!.Q1 = 5;
      }),
    );
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => /negative marks/.test(i.message))).toBe(true);
  });

  it('an OR column that does not supply the optional marks', () => {
    const report = validateBlueprint(
      broken((b) => {
        b.optionalMatrix['SCI-2']!.Q7 = 0;
      }),
    );
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.section === 'Q7' && /optional marks/.test(i.message))).toBe(
      true,
    );
  });

  it('a paper with no time limit', () => {
    const report = validateBlueprint(broken((b) => (b.durationMin = 0)));
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => /more than zero minutes/.test(i.message))).toBe(true);
  });
});
