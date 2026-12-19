import {describe, expect, it} from 'vitest';
import {enterSaves, isTypingTarget, markFromKey} from '../../lib/checking/keys';

/** The checking screen's keyboard (spec §12.3): half marks without the mouse. */

describe('marks from keys', () => {
  it('gives whole marks for digits up to the question’s marks', () => {
    expect(markFromKey('0', null, 2)).toBe(0);
    expect(markFromKey('2', null, 2)).toBe(2);
    expect(markFromKey('3', null, 2)).toBeUndefined();
    expect(markFromKey('5', 1, 5)).toBe(5);
  });

  it('adds a half to a whole mark with "." or "h"', () => {
    expect(markFromKey('.', 1, 2)).toBe(1.5);
    expect(markFromKey('h', 4, 5)).toBe(4.5);
    // Pressing it twice does not run on: 1½ stays 1½.
    expect(markFromKey('.', 1.5, 2)).toBe(1.5);
    // Nothing chosen yet: a half.
    expect(markFromKey('.', null, 2)).toBe(0.5);
    // Never past the question's marks.
    expect(markFromKey('.', 2, 2)).toBeUndefined();
  });

  it('steps by a half with "-" and "=" / "+"', () => {
    expect(markFromKey('-', 2, 2)).toBe(1.5);
    expect(markFromKey('-', 0, 2)).toBe(0);
    expect(markFromKey('-', null, 2)).toBeUndefined();
    expect(markFromKey('=', 1, 2)).toBe(1.5);
    expect(markFromKey('+', null, 5)).toBe(0.5);
    expect(markFromKey('=', 2, 2)).toBeUndefined();
  });

  it('ignores every other key', () => {
    expect(markFromKey('a', 1, 2)).toBeUndefined();
    expect(markFromKey('Enter', 1, 2)).toBeUndefined();
  });
});

describe('where keys go', () => {
  it('treats the remark and reason boxes as typing, not the marks radios', () => {
    expect(isTypingTarget({tagName: 'TEXTAREA'})).toBe(true);
    expect(isTypingTarget({tagName: 'INPUT', type: 'text'})).toBe(true);
    expect(isTypingTarget({tagName: 'INPUT', type: 'radio'})).toBe(false);
    expect(isTypingTarget({tagName: 'DIV', isContentEditable: true})).toBe(true);
    expect(isTypingTarget({tagName: 'BODY'})).toBe(false);
  });

  it('saves on Enter only away from links, buttons and text fields', () => {
    expect(enterSaves({tagName: 'BODY'})).toBe(true);
    expect(enterSaves({tagName: 'INPUT', type: 'radio'})).toBe(true);
    expect(enterSaves({tagName: 'A'})).toBe(false);
    expect(enterSaves({tagName: 'BUTTON'})).toBe(false);
    expect(enterSaves({tagName: 'TEXTAREA'})).toBe(false);
    expect(enterSaves({tagName: 'INPUT', type: 'checkbox'})).toBe(false);
    expect(enterSaves(null)).toBe(true);
  });
});
