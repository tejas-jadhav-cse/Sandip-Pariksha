import {describe, expect, it} from 'vitest';
import type {Blueprint} from '../../lib/engine/blueprint';
import {
  DEFAULT_READINESS_WEIGHTS,
  accuracyBand,
  chapterPriority,
  readinessScore,
} from '../../lib/analytics/readiness';

/**
 * The readiness score (spec §9.4).
 *
 * One number a student is told every day, so what it is made of has to be
 * exactly what the spec says: 0.6 weighted concept accuracy, 0.3 the last
 * three full mocks out of eighty, 0.1 how much of the syllabus they have
 * touched.
 *
 * The weighting is the part worth testing hardest. A chapter worth twenty
 * board marks must move this more than one worth ten, or the number tells a
 * student to revise the wrong thing.
 */

const blueprint: Blueprint = {
  durationMin: 150,
  totalMarks: 80,
  sections: [],
  matrix: {
    'SCI-1': {Q1: 2, Q2: 1, Q3: 2, Q4: 6, Q5: 3, Q6: 1, Q8A: 5},
    'SCI-2': {Q1: 2, Q2: 1, Q3: 2, Q4: 2, Q6: 1, Q7: 2},
    'SCI-3': {Q1: 2, Q2: 2, Q3: 1, Q4: 4, Q6: 1, Q8B: 5},
  },
  optionalMatrix: {},
};

// SCI-1 is worth 20, SCI-2 10, SCI-3 15.
const full = {
  blueprint,
  conceptsAttempted: 10,
  conceptsTotal: 10,
  weights: DEFAULT_READINESS_WEIGHTS,
};

describe('the readiness score', () => {
  it('is zero for a student who has done nothing', () => {
    expect(
      readinessScore({
        blueprint,
        chapters: [],
        recentMocks: [],
        conceptsAttempted: 0,
        conceptsTotal: 40,
      }).score,
    ).toBe(0);
  });

  it('is a hundred for a student who is perfect at everything', () => {
    expect(
      readinessScore({
        ...full,
        chapters: [
          {chapterCode: 'SCI-1', accuracy: 1},
          {chapterCode: 'SCI-2', accuracy: 1},
          {chapterCode: 'SCI-3', accuracy: 1},
        ],
        recentMocks: [80, 80, 80],
      }).score,
    ).toBe(100);
  });

  it('weights a chapter by what it is worth in the board paper', () => {
    // Same two accuracies, swapped between a 20-mark chapter and a 10-mark
    // one. Being good at the heavier chapter has to score higher.
    const heavyGood = readinessScore({
      ...full,
      chapters: [
        {chapterCode: 'SCI-1', accuracy: 1},
        {chapterCode: 'SCI-2', accuracy: 0},
      ],
      recentMocks: [],
    });
    const lightGood = readinessScore({
      ...full,
      chapters: [
        {chapterCode: 'SCI-1', accuracy: 0},
        {chapterCode: 'SCI-2', accuracy: 1},
      ],
      recentMocks: [],
    });

    expect(heavyGood.score).toBeGreaterThan(lightGood.score);
    // 20 of 30 marks against 10 of 30.
    expect(heavyGood.conceptAccuracy).toBeCloseTo(66.7, 0);
    expect(lightGood.conceptAccuracy).toBeCloseTo(33.3, 0);
  });

  it('uses only the last three mocks, newest first', () => {
    const result = readinessScore({
      ...full,
      chapters: [],
      // A bad fourth mock from long ago must not drag the number down.
      recentMocks: [80, 80, 80, 0],
    });
    expect(result.mockAverage).toBe(100);
  });

  it('counts an untouched syllabus against a student who is perfect on one chapter', () => {
    const narrow = readinessScore({
      blueprint,
      chapters: [{chapterCode: 'SCI-1', accuracy: 1}],
      recentMocks: [],
      conceptsAttempted: 4,
      conceptsTotal: 40,
    });
    // 0.6 × 100 + 0.3 × 0 + 0.1 × 10 = 61.
    expect(narrow.score).toBe(61);
    expect(narrow.syllabusAttempted).toBe(10);
  });

  it('ignores a chapter the blueprint does not know', () => {
    const result = readinessScore({
      ...full,
      chapters: [
        {chapterCode: 'SCI-1', accuracy: 1},
        {chapterCode: 'NOT-A-CHAPTER', accuracy: 0},
      ],
      recentMocks: [],
    });
    expect(result.conceptAccuracy).toBe(100);
  });

  it('never leaves 0–100, whatever it is handed', () => {
    const result = readinessScore({
      ...full,
      chapters: [{chapterCode: 'SCI-1', accuracy: 5}],
      recentMocks: [800, 800, 800],
    });
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.score).toBeGreaterThanOrEqual(0);
  });

  it('survives a stream whose blueprint has no marks at all', () => {
    const empty: Blueprint = {...blueprint, matrix: {}, totalMarks: 80};
    const result = readinessScore({
      blueprint: empty,
      chapters: [{chapterCode: 'SCI-1', accuracy: 1}],
      recentMocks: [],
      conceptsAttempted: 0,
      conceptsTotal: 0,
    });
    expect(result.score).toBe(0);
  });

  it('respects weights a super admin has moved', () => {
    const mocksOnly = readinessScore({
      ...full,
      chapters: [{chapterCode: 'SCI-1', accuracy: 0}],
      recentMocks: [80],
      weights: {concepts: 0, mocks: 1, syllabus: 0},
    });
    expect(mocksOnly.score).toBe(100);
  });
});

describe('chapter priority', () => {
  it('puts a weak heavy chapter above a weak light one', () => {
    expect(chapterPriority(0.4, 20)).toBe('HIGH');
    expect(chapterPriority(0.4, 10)).toBe('MEDIUM');
  });

  it('leaves a strong chapter alone whatever it is worth', () => {
    expect(chapterPriority(0.9, 20)).toBe('LOW');
  });
});

describe('the accuracy bands the designs draw', () => {
  it('splits at 70 and 50, and keeps "not tried" apart from zero', () => {
    expect(accuracyBand(null)).toBe('none');
    expect(accuracyBand(0)).toBe('low');
    expect(accuracyBand(0.49)).toBe('low');
    expect(accuracyBand(0.5)).toBe('mid');
    expect(accuracyBand(0.69)).toBe('mid');
    expect(accuracyBand(0.7)).toBe('high');
  });
});
