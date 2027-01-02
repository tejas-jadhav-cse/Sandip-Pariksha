import {describe, expect, it} from 'vitest';
import {fullPaperCells} from '../../lib/engine/paper';
import {
  builtSettings,
  generatedFrom,
  inSharedPool,
  isBuiltPaper,
  missingCells,
  shortAttemptIn,
} from '../../lib/papers/built';
import {SCIENCE_BLUEPRINT} from '../../prisma/seed/blueprints';

/** Shared papers drawn from the question bank (D-171). */

describe('the questions a shared paper may draw (D-62)', () => {
  const own = new Set(['mine']);

  it('takes the published bank, and what the paper it replaces held back', () => {
    expect(inSharedPool({id: 'a', status: 'PUBLISHED'}, own)).toBe(true);
    expect(inSharedPool({id: 'mine', status: 'RESERVED'}, own)).toBe(true);
  });

  it('never takes another live paper’s, a draft or an archived question', () => {
    for (const status of ['RESERVED', 'DRAFT', 'IN_REVIEW', 'ARCHIVED']) {
      expect(inSharedPool({id: 'a', status}, own)).toBe(false);
    }
  });

  it('lets a live paper reuse what only finished exams held back (D-172)', () => {
    const spent = new Set(['a']);
    expect(inSharedPool({id: 'a', status: 'RESERVED'}, own, spent)).toBe(true);
    expect(inSharedPool({id: 'b', status: 'RESERVED'}, own, spent)).toBe(false);
  });
});

describe('what a generated paper remembers', () => {
  const from = {
    chapterCodes: ['SCI-1'],
    counts: {Q1: 2},
    mix: {EASY: 30, MEDIUM: 50, HARD: 20},
    difficulty: {EASY: 1, MEDIUM: 1, HARD: 0},
  };

  it('is how it was asked for, with anti-cheating on only for the hall', () => {
    expect(generatedFrom(builtSettings('LIVE', from))).toEqual(from);
    expect(isBuiltPaper(builtSettings('MODEL', from))).toBe(true);
    expect(builtSettings('LIVE', from).integrity).toBe(true);
    expect(builtSettings('MODEL', from).integrity).toBe(false);
  });

  it('can count its own number of Q7 answers, else the blueprint’s', () => {
    expect(shortAttemptIn(builtSettings('LIVE', from, 7), 5)).toBe(7);
    expect(shortAttemptIn(builtSettings('LIVE', from), 5)).toBe(5);
    expect(shortAttemptIn(null, 5)).toBe(5);
  });

  it('is nothing for an uploaded or hand-built paper', () => {
    for (const settings of [null, {}, {built: true}, {generated: {difficulty: {EASY: 1}}}]) {
      expect(generatedFrom(settings)).toBeNull();
    }
  });
});

describe('a draft the old builder left half-filled', () => {
  const whole = fullPaperCells(SCIENCE_BLUEPRINT).flatMap((cell) =>
    Array.from({length: cell.need}, () => ({
      section: cell.section.code,
      chapterCode: cell.chapterCode,
    })),
  );

  it('is short by the cells it has not filled', () => {
    expect(missingCells(SCIENCE_BLUEPRINT, whole)).toEqual([]);
    expect(missingCells(SCIENCE_BLUEPRINT, whole.slice(1))).toHaveLength(1);
    expect(missingCells(SCIENCE_BLUEPRINT, []).length).toBeGreaterThan(20);
  });
});
