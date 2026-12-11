/**
 * What counts as a concept, and what does not (M10A §4).
 *
 * The concept list is read out of a rendered roadmap and then **seeds the
 * faculty syllabus**, so what it leaves out matters as much as what it keeps.
 * Every rule that decides this lives here rather than in the extractor, so a
 * teacher's "it keeps picking up the exam tips" can be answered by editing a
 * list instead of a function.
 *
 * All matching is done on text that has been lower-cased and had its
 * whitespace collapsed.
 */

/**
 * Labels that mark a block as commentary rather than a concept.
 *
 * A card carrying one of these — or sitting inside a box that does — is
 * skipped whole. These are the labels the posters actually print; add to them
 * rather than loosening them, because a loose rule drops real topics.
 */
export const CALLOUT_LABELS: readonly string[] = [
  'exam tip',
  'exam tips',
  'memory trick',
  'memory tricks',
  'real-world example',
  'real world example',
  'real-world',
  'from the book',
  'from book',
  'advantage',
  'advantages',
  'limitation',
  'limitations',
  'pros',
  'cons',
  'note',
  'remember',
];

/**
 * Headings that are not concepts themselves, but sit among concepts.
 *
 * Only the heading goes; what follows it is ordinary syllabus.
 */
export const EXCLUDED_REGIONS: readonly string[] = [
  'board marking scheme',
  'what is this chapter about?',
  'how to use this roadmap',
];

/**
 * Headings that end the syllabus.
 *
 * The posters print these at the very bottom — "Comparison tables and
 * diagrams are at the end", as Chapter 1 says in its own instructions — so
 * the heading **and everything below it** is commentary: the table titles,
 * the figure captions and the rest.
 */
export const TAIL_REGIONS: readonly string[] = [
  'frequently confused concepts',
  'diagrams from the book',
];

/** The creators' footer and the textbook credit (R-1). Never a concept. */
export const CREDIT_PATTERNS: readonly RegExp[] = [
  /crafted with/i,
  /tejas jadhav/i,
  /sai kannadkar/i,
  /balbharati/i,
  /^source:/i,
  /first edition/i,
];

/**
 * Headings whose children are an argument, not a syllabus.
 *
 * "Advantages", "Pros and cons" and the rest are real cards on a poster and
 * stay in the List. What hangs under them — "Saves time", "High cost",
 * "Jobs" — is the bullet points of that argument, and is not a thing anybody
 * is examined on. Left in, it is what a student's syllabus fills up with
 * (owner's review of EXTRACTED-LISTS.md).
 *
 * Matched after the section code and trailing punctuation are stripped, so
 * "2.3 Advantages:" counts.
 */
export const BENEFIT_HEADINGS: readonly string[] = [
  'advantage',
  'advantages',
  'benefit',
  'benefits',
  'disadvantage',
  'disadvantages',
  'drawback',
  'drawbacks',
  'limitation',
  'limitations',
  'merit',
  'merits',
  'demerit',
  'demerits',
  'pros',
  'cons',
  'pros and cons',
  'pros & cons',
  'advantages and disadvantages',
  'advantages and limitations',
  'benefits and limitations',
];

/**
 * How tall the credits strip can be, in poster pixels.
 *
 * The strip is one or two lines at the foot of the poster. The same words
 * appear in the body — Chapter 1 cites ebalbharati.in halfway down — so the
 * crop is anchored to the bottom and reaches no further up than this.
 */
export const CREDITS_BAND = 140;

/** The poster's own self-description: "9 branches · 37 topics · 96 sub-nodes". */
export const HEADER_PATTERNS: readonly RegExp[] = [
  /\d+\s*branch(es)?\s*[·•|,]/i,
  /\d+\s*topics?\s*[·•|,]/i,
  /\d+\s*sub-?nodes?/i,
];

/**
 * A concept is a *name*, not a sentence.
 *
 * Eight words and seventy characters is wide enough for "Computerised
 * Accounting with GST" and narrow enough to drop the line that explains it.
 * A full stop at the end is the clearest signal of all: titles do not have
 * one.
 */
export const CONCEPT_SHAPE = {
  maxWords: 8,
  maxChars: 70,
  minChars: 2,
} as const;

/** "1.2", "1.5–1.7" — a section number, whatever size it is printed at. */
export const SECTION_CODE = /^(\d+\.\d+(?:\s*[–—-]\s*\d+\.\d+)?)\b/;

/** "Chapter 3", at the top of a chapter's band on the complete map. */
export const CHAPTER_HEADING = /^chapter\s+(\d+)\b/i;

export function normalise(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function isCredit(text: string): boolean {
  return CREDIT_PATTERNS.some((pattern) => pattern.test(text));
}

export function isPosterHeader(text: string): boolean {
  return HEADER_PATTERNS.some((pattern) => pattern.test(text));
}

export function isCalloutLabel(text: string): boolean {
  // Leading "+" and "−" are how the posters mark advantages and limitations.
  const cleaned = normalise(text)
    .toLowerCase()
    .replace(/^[+−–-]\s*/, '')
    .replace(/[:：]\s*$/, '');
  return CALLOUT_LABELS.includes(cleaned);
}

function matchesAny(text: string, labels: readonly string[]): boolean {
  const cleaned = normalise(text)
    .toLowerCase()
    .replace(/[:：]\s*$/, '');
  return labels.some((label) => cleaned === label || cleaned.startsWith(`${label} `));
}

export function isExcludedRegion(text: string): boolean {
  return matchesAny(text, EXCLUDED_REGIONS);
}

/** A heading below which nothing is syllabus any more. */
export function isTailRegion(text: string): boolean {
  return matchesAny(text, TAIL_REGIONS);
}

/**
 * Whether a line reads as the name of something rather than a statement
 * about it.
 */
export function looksLikeConcept(text: string): boolean {
  const cleaned = normalise(text);
  if (cleaned.length < CONCEPT_SHAPE.minChars) return false;
  if (cleaned.length > CONCEPT_SHAPE.maxChars) return false;
  if (cleaned.split(' ').length > CONCEPT_SHAPE.maxWords) return false;
  // A sentence-ending full stop. "datetime-local" and "1.2" keep theirs.
  if (/[.!?]$/.test(cleaned) && !/\b\d\.$/.test(cleaned)) return false;
  if (isCredit(cleaned) || isPosterHeader(cleaned) || isCalloutLabel(cleaned)) return false;
  return true;
}

/**
 * Section codes, compared the way a syllabus is read.
 *
 * `1.10` comes after `1.9`, not between `1.1` and `1.2`, so the parts are
 * compared as numbers. A range — `1.5–1.7` — sorts by where it starts.
 */
export function compareSectionCodes(left: string, right: string): number {
  const parts = (code: string) =>
    (code.split(/[–—-]/)[0] ?? '').split('.').map((part) => Number(part.trim()) || 0);

  const a = parts(left);
  const b = parts(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
