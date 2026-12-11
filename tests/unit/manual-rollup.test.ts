import {describe, expect, it, vi, beforeEach} from 'vitest';

/**
 * Q7 and Q8 reaching the question-type chart (D-69).
 *
 * The auto-scored sections roll up inside `finishAttempt`; these two cannot,
 * because they have no mark until a teacher gives one days later. The part
 * worth testing is re-marking: a teacher who changes 1 to 2 must move the
 * totals by one, not add two more and a second attempt.
 */

const conceptUpsert = vi.fn();
const typeUpsert = vi.fn();

vi.mock('../../lib/prisma', () => ({
  prisma: {
    conceptStat: {upsert: conceptUpsert},
    typeStat: {upsert: typeUpsert},
  },
}));

const {rollUpManualMark} = await import('../../lib/analytics/rollup');

const base = {
  userId: 'student-1',
  conceptId: 'concept-1',
  type: 'SHORT' as const,
  questionMarks: 2,
};

beforeEach(() => {
  conceptUpsert.mockReset().mockResolvedValue({});
  typeUpsert.mockReset().mockResolvedValue({});
});

describe('the first mark on an answer', () => {
  it('adds one attempt and the question’s marks to what was offered', async () => {
    await rollUpManualMark({...base, previousMarks: null, marks: 1.5});

    expect(typeUpsert.mock.calls[0]![0].update).toEqual({
      attempts: {increment: 1},
      correct: {increment: 1.5},
      possible: {increment: 2},
    });
  });

  it('counts half marks or better as knowing the concept', async () => {
    await rollUpManualMark({...base, previousMarks: null, marks: 1});
    expect(conceptUpsert.mock.calls[0]![0].update.correct).toEqual({increment: 1});

    conceptUpsert.mockClear();
    await rollUpManualMark({...base, previousMarks: null, marks: 0.5});
    expect(conceptUpsert.mock.calls[0]![0].update.correct).toEqual({increment: 0});
  });
});

describe('a re-mark', () => {
  it('moves the marks by the difference and adds no second attempt', async () => {
    await rollUpManualMark({...base, previousMarks: 1, marks: 2});

    expect(typeUpsert.mock.calls[0]![0].update).toEqual({
      attempts: {increment: 0},
      correct: {increment: 1},
      possible: {increment: 0},
    });
  });

  it('takes marks back when a mark is lowered', async () => {
    await rollUpManualMark({...base, previousMarks: 2, marks: 0.5});

    expect(typeUpsert.mock.calls[0]![0].update.correct).toEqual({increment: -1.5});
    // 2 of 2 was a pass, 0.5 of 2 is not: the concept loses its one.
    expect(conceptUpsert.mock.calls[0]![0].update.correct).toEqual({increment: -1});
  });

  it('leaves the concept alone when a change stays on the same side of half', async () => {
    await rollUpManualMark({...base, previousMarks: 1.5, marks: 2});
    expect(conceptUpsert.mock.calls[0]![0].update.correct).toEqual({increment: 0});
  });
});

describe('what it refuses to touch', () => {
  it('ignores an auto-scored type, which finishAttempt already counted', async () => {
    await rollUpManualMark({...base, type: 'FIB', previousMarks: null, marks: 1});

    expect(conceptUpsert).not.toHaveBeenCalled();
    expect(typeUpsert).not.toHaveBeenCalled();
  });

  it('handles a five-mark Q8 on the same half-marks rule', async () => {
    await rollUpManualMark({
      userId: 'student-1',
      conceptId: 'concept-1',
      type: 'CODE',
      questionMarks: 5,
      previousMarks: null,
      marks: 2.5,
    });
    expect(conceptUpsert.mock.calls[0]![0].update.correct).toEqual({increment: 1});
  });
});
