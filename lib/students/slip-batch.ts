import {randomBytes} from 'node:crypto';
import {getRedis} from '../redis';
import type {CredentialListStudent} from '../pdf/slips';

/**
 * A freshly issued set of passwords, waiting to be printed (spec §13.6).
 *
 * Passwords are stored only as an Argon2id hash, so a slip cannot be
 * reprinted later — reprinting means resetting. That leaves a short gap
 * between "issue" and "print" where the plain passwords have to live
 * somewhere, and this is it: Redis, under a random token, for fifteen
 * minutes.
 *
 * Why not the URL, or a hidden form field? A URL ends up in browser history
 * and in any proxy log on the way, and a page that can be refreshed would
 * either reprint stale passwords or silently reset them again. A token the
 * teacher's browser holds for one download is the smallest window that still
 * lets them print.
 */

const PREFIX = 'slips:';
export const SLIP_BATCH_TTL_SECONDS = 15 * 60;

export interface SlipBatch {
  /** Who issued them — only they may download. */
  issuedById: string;
  /** Shown as the credential list's heading. */
  heading: string;
  issuedAt: string;
  students: CredentialListStudent[];
}

export async function storeSlipBatch(batch: SlipBatch): Promise<string> {
  const token = randomBytes(24).toString('base64url');
  await getRedis().set(`${PREFIX}${token}`, JSON.stringify(batch), 'EX', SLIP_BATCH_TTL_SECONDS);
  return token;
}

export async function readSlipBatch(token: string): Promise<SlipBatch | null> {
  // The token comes off a URL; anything that is not what we issued is a miss.
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(token)) return null;

  const raw = await getRedis().get(`${PREFIX}${token}`);
  if (!raw) return null;

  try {
    return JSON.parse(raw) as SlipBatch;
  } catch {
    return null;
  }
}

/** Used once the teacher has the PDF, so the plain passwords stop existing. */
export async function discardSlipBatch(token: string): Promise<void> {
  await getRedis().del(`${PREFIX}${token}`);
}
