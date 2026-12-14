import {randomInt} from 'node:crypto';
import {CODE_ALPHABET} from './code-format';

/**
 * The code a student types to join a live exam (v2 §5, D-114).
 *
 * `abc-defg-hij`, like a meeting code: three, four and three lowercase
 * letters, read aloud or off a board and typed by forty people at once. The
 * alphabet leaves out `i`, `l` and `o`, the letters that pass for each other
 * or for digits. 23^10 is about 4 × 10^13 codes, which together with the
 * per-IP and per-account rate limit is what makes guessing pointless — and a
 * code never admits anyone on its own: the student still signs in with their
 * PRN and must be in one of the exam's batches.
 *
 * Exams created before v2 carry the old `7KQ-4M2` codes. Those are still
 * found when typed, so a code already written on a board keeps working.
 */

const GROUPS = [3, 4, 3] as const;

export function generateExamCode(): string {
  return GROUPS.map((size) =>
    Array.from({length: size}, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(''),
  ).join('-');
}

export {CODE_ALPHABET, isExamCode, isTypedCodeComplete, normaliseExamCode} from './code-format';
