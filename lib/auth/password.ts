import {randomInt} from 'node:crypto';
import {hash, verify} from '@node-rs/argon2';

/**
 * Password hashing (spec §4: Argon2id) and the generator used when faculty
 * issue or reset a student's password (spec §13.6).
 *
 * Parameters follow the OWASP Password Storage Cheat Sheet's Argon2id
 * recommendation (19 MiB, 2 iterations, 1 degree of parallelism). They are
 * deliberately modest: sign-in happens on a lab PC and 300 students may sign
 * in within the same minute before a live exam.
 */
const ARGON2_OPTIONS = {
  // 2 = Argon2id in @node-rs/argon2's Algorithm enum.
  algorithm: 2 as const,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, ARGON2_OPTIONS);
}

/**
 * Never throws on a malformed stored hash — a corrupt row must read as
 * "wrong password", not as a 500 that tells an attacker the account exists.
 */
export async function verifyPassword(storedHash: string, plain: string): Promise<boolean> {
  try {
    return await verify(storedHash, plain);
  } catch {
    return false;
  }
}

/**
 * Issued-password alphabet (spec §13.6): letters and digits with the
 * look-alikes O, 0, I, l and 1 removed, because students read these off a
 * printed slip.
 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export const ISSUED_PASSWORD_LENGTH = 8;

export function generatePassword(length = ISSUED_PASSWORD_LENGTH): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ALPHABET[randomInt(ALPHABET.length)];
  }
  return out;
}
