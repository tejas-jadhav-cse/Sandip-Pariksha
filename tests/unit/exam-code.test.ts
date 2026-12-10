import {describe, expect, it} from 'vitest';
import {generateExamCode, isExamCode, normaliseExamCode} from '../../lib/live/code';

/**
 * The code a student types to reach a live exam (spec §12.3).
 *
 * It is read off a board at the front of a lab and typed by forty people at
 * once, so the only property that really matters is that no two characters
 * can be confused at the back of the room.
 */

describe('generating a code', () => {
  it('is two groups of three, dashed', () => {
    for (let n = 0; n < 50; n += 1) {
      expect(generateExamCode()).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
    }
  });

  it('never uses a character that can be misread', () => {
    // O/0, I/1/L, S/5, B/8 are all out: a code is copied by eye.
    const banned = /[O0IL1S5B8U]/;
    for (let n = 0; n < 200; n += 1) {
      expect(generateExamCode()).not.toMatch(banned);
    }
  });

  it('does not repeat itself in any run a college would see', () => {
    const codes = new Set(Array.from({length: 500}, generateExamCode));
    // 26^6 is 300 million; 500 draws colliding would mean the generator is
    // not drawing at all.
    expect(codes.size).toBe(500);
  });

  it('recognises its own output', () => {
    for (let n = 0; n < 50; n += 1) {
      expect(isExamCode(generateExamCode())).toBe(true);
    }
  });
});

describe('reading what a student typed', () => {
  it('forgives case, spaces and a missing dash', () => {
    expect(normaliseExamCode('7kq4m2')).toBe('7KQ-4M2');
    expect(normaliseExamCode('7KQ 4M2')).toBe('7KQ-4M2');
    expect(normaliseExamCode(' 7kq-4m2 ')).toBe('7KQ-4M2');
  });

  it('does not guess at a character the scheme never issues', () => {
    // Folding a typed O into Q could walk a student onto a different exam
    // that really exists. "No exam with that code" is the right answer.
    expect(isExamCode(normaliseExamCode('7KO-4M2'))).toBe(false);
    expect(isExamCode(normaliseExamCode('IKQ-4M2'))).toBe(false);
  });

  it('leaves a wrong-length entry alone rather than padding it', () => {
    expect(normaliseExamCode('7KQ')).toBe('7KQ');
    expect(isExamCode(normaliseExamCode('7KQ'))).toBe(false);
  });
});
