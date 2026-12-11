import {describe, expect, it} from 'vitest';
import {COMPLETE_COLOUR, chapterColour} from '../../lib/roadmaps/chapter-colours';

/**
 * A chapter's colour (M10A polish).
 *
 * The property that matters is that it never changes: a student learns that
 * chapter 3 is the green one, and a colour that moved when a chapter was
 * renamed or re-uploaded would be worse than no colour at all.
 */
describe('chapterColour', () => {
  it('gives the same chapter the same colour every time', () => {
    for (const number of [1, 2, 3, 4, 5, 6]) {
      expect(chapterColour(number)).toEqual(chapterColour(number));
    }
  });

  it('gives the six chapters of a paper six different colours', () => {
    const lines = [1, 2, 3, 4, 5, 6].map((number) => chapterColour(number).line);
    expect(new Set(lines).size).toBe(6);
  });

  it('wraps rather than running out', () => {
    // A subject with more chapters than the wheel has colours repeats them.
    // Repeating beats undefined.
    expect(chapterColour(7)).toEqual(chapterColour(1));
    expect(chapterColour(13)).toEqual(chapterColour(1));
  });

  it('uses Astryx tokens, never a hex value (spec §0.5)', () => {
    for (const number of [1, 2, 3, 4, 5, 6, null]) {
      const colour = chapterColour(number);
      expect(colour.line).toMatch(/^var\(--color-/);
      expect(colour.border).toMatch(/^var\(--color-/);
    }
  });

  it('gives the complete-syllabus map the neutral line', () => {
    expect(chapterColour(null)).toEqual(COMPLETE_COLOUR);
  });
});
