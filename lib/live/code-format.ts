/**
 * Reading a typed live-exam code (v2 §5). No Node imports, so the join page
 * can enable its button as the student types. See `code.ts` for the scheme.
 */

export const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz';

const LEGACY_ALPHABET = '234679ACDEFGHJKMNPQRTVWXYZ';

/**
 * What a student actually types — any case, with or without dashes, spaces —
 * as the code we store. It does not guess at misread letters: an `l` is a
 * letter this scheme never issues, and folding it into another could walk
 * someone onto a different exam.
 */
export function normaliseExamCode(input: string): string {
  const cleaned = input.replace(/[^A-Za-z0-9]/g, '');
  if (cleaned.length === 10) {
    const lower = cleaned.toLowerCase();
    return `${lower.slice(0, 3)}-${lower.slice(3, 7)}-${lower.slice(7)}`;
  }
  if (cleaned.length === 6) {
    const upper = cleaned.toUpperCase();
    return `${upper.slice(0, 3)}-${upper.slice(3)}`;
  }
  return cleaned.toLowerCase();
}

const CODE = new RegExp(`^[${CODE_ALPHABET}]{3}-[${CODE_ALPHABET}]{4}-[${CODE_ALPHABET}]{3}$`);
const LEGACY = new RegExp(`^[${LEGACY_ALPHABET}]{3}-[${LEGACY_ALPHABET}]{3}$`);

/** A normalised code in either format. */
export function isExamCode(value: string): boolean {
  return CODE.test(value) || LEGACY.test(value);
}

/** Whether what has been typed so far could be submitted (the Join button). */
export function isTypedCodeComplete(input: string): boolean {
  return isExamCode(normaliseExamCode(input));
}
