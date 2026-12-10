import {randomInt} from 'node:crypto';

/**
 * The exam code a student types to reach their paper (spec §7, §12.3).
 *
 * Six characters in two groups of three — `7KQ-4M2` — because it is read off
 * a board at the front of a lab and typed by forty people at once. Everything
 * about the alphabet follows from that: no `O` or `0`, no `I`, `1` or `L`, no
 * `S` or `5`, no `B` or `8`. What is left cannot be misread at the back of a
 * room, which matters more than the extra entropy.
 *
 * It is not a secret. The lobby checks the student's batch, the session and
 * whether they are already writing somewhere else; the code is a convenience,
 * and `crypto` is used anyway because there is no reason not to.
 */

/** 26 symbols, none of which can be confused with another on a whiteboard. */
const ALPHABET = '234679ACDEFGHJKMNPQRTVWXYZ';

const GROUP = 3;

export function generateExamCode(): string {
  const pick = () =>
    Array.from({length: GROUP}, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${pick()}-${pick()}`;
}

/**
 * Accepts what a student actually types: lower case, a missing dash, spaces.
 *
 * It does NOT guess at misread characters. The alphabet already excludes
 * every confusable pair, so a typed `0` or `I` is a character this scheme
 * never issues — and silently folding it into `Q` or `J` could walk somebody
 * onto a different, valid exam. "No exam with that code" is the right answer.
 */
export function normaliseExamCode(input: string): string {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length !== GROUP * 2) return cleaned;
  return `${cleaned.slice(0, GROUP)}-${cleaned.slice(GROUP)}`;
}

export function isExamCode(value: string): boolean {
  return new RegExp(`^[${ALPHABET}]{${GROUP}}-[${ALPHABET}]{${GROUP}}$`).test(value);
}
