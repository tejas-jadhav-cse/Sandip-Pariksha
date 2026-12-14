import {describe, expect, it} from 'vitest';
import {
  CODE_ALPHABET,
  generateExamCode,
  isExamCode,
  isTypedCodeComplete,
  normaliseExamCode,
} from '../../lib/live/code';

describe('live exam codes (v2 §5)', () => {
  it('are abc-defg-hij in lowercase', () => {
    for (let i = 0; i < 200; i += 1) {
      expect(generateExamCode()).toMatch(/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/);
    }
  });

  it('never use i, l or o', () => {
    expect(CODE_ALPHABET).not.toMatch(/[ilo]/);
    for (let i = 0; i < 500; i += 1) expect(generateExamCode()).not.toMatch(/[ilo]/);
  });

  it('do not repeat in practice', () => {
    const codes = new Set(Array.from({length: 2000}, generateExamCode));
    expect(codes.size).toBe(2000);
  });

  it('accept any case, with or without dashes or spaces', () => {
    expect(normaliseExamCode('ABCDEFGHJK')).toBe('abc-defg-hjk');
    expect(normaliseExamCode(' abc defg hjk ')).toBe('abc-defg-hjk');
    expect(normaliseExamCode('aBc-DeFg-HjK')).toBe('abc-defg-hjk');
    expect(isTypedCodeComplete('abcdefghjk')).toBe(true);
  });

  it('refuse letters the scheme never issues instead of guessing', () => {
    expect(isTypedCodeComplete('abc-defg-hil')).toBe(false);
    expect(isTypedCodeComplete('abc-defg-hj')).toBe(false);
    expect(isTypedCodeComplete('')).toBe(false);
  });

  it('still find a code from before v2', () => {
    expect(normaliseExamCode('7kq4m2')).toBe('7KQ-4M2');
    expect(isExamCode('7KQ-4M2')).toBe(true);
    expect(isExamCode('7KO-4M2')).toBe(false);
  });
});
