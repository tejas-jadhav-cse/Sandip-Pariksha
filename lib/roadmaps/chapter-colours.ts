/**
 * A colour per chapter, the same one everywhere (M10A polish, items 2 and 4).
 *
 * The point is recognition rather than decoration: chapter 3 is the green one
 * on the index, in the jump strip and anywhere else it appears, so a student
 * who has been reading it for a week finds it without reading the labels.
 *
 * Keyed on the chapter **number**, so the colour survives a rename, a
 * re-upload and a reordered list. Six of them because an HSC IT paper has six
 * chapters; a seventh wraps round rather than running out, and that is better
 * than an undefined colour.
 *
 * Astryx tokens only (spec §0.5) — these are the theme's accent family, not
 * hand-picked hex.
 */

export interface ChapterColour {
  /** The 4px line down the left of a card. */
  line: string;
  /** A tinted surface, for the active pill's underline. */
  border: string;
}

const WHEEL: ChapterColour[] = [
  {line: 'var(--color-icon-blue)', border: 'var(--color-border-blue)'},
  {line: 'var(--color-icon-green)', border: 'var(--color-border-green)'},
  {line: 'var(--color-icon-purple)', border: 'var(--color-border-purple)'},
  {line: 'var(--color-icon-orange)', border: 'var(--color-border-orange)'},
  {line: 'var(--color-icon-pink)', border: 'var(--color-border-pink)'},
  {line: 'var(--color-icon-teal)', border: 'var(--color-border-teal)'},
];

/** The complete-syllabus map is not a chapter and takes the neutral line. */
export const COMPLETE_COLOUR: ChapterColour = {
  line: 'var(--color-text-secondary)',
  border: 'var(--color-border-emphasized)',
};

export function chapterColour(chapterNumber: number | null): ChapterColour {
  if (chapterNumber === null) return COMPLETE_COLOUR;
  const index = (Math.abs(Math.trunc(chapterNumber)) - 1) % WHEEL.length;
  return WHEEL[index] ?? COMPLETE_COLOUR;
}
