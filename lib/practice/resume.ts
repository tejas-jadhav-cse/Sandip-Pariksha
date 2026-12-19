import type {KeyedQuestion} from '../engine/check';
import type {ScoringRules} from '../engine/score';
import type {Draft, RunnerQuestion} from '../../components/practice/types';

/**
 * Where a practice session is kept so a refresh carries on with it (v2 §4).
 *
 * In this tab's sessionStorage, nowhere else: the batch, what the student
 * typed and picked, where they are, which questions were skipped, every
 * verdict and which of them the server already has. Nothing here is asked of
 * the server (D-113) — the page a refresh brings back draws a new batch,
 * and the runner keeps this one instead.
 *
 * Keyed by student and by the session's address, so another student signing
 * in on the same tab, or another chapter, starts fresh. A session older than
 * `MAX_AGE_MS` is dropped rather than resumed. Every storage call is wrapped:
 * a locked-down lab browser that throws simply gets no resume.
 */

export const MAX_AGE_MS = 6 * 3600 * 1000;

export interface SavedSession {
  v: 1;
  questions: RunnerQuestion[];
  keys: KeyedQuestion[];
  seed: number;
  rules: ScoringRules;
  drafts: Record<string, Draft>;
  index: number;
  skipped: string[];
  results: [string, {isCorrect: boolean; marksAwarded: number}][];
  sent: string[];
  clientId: string;
  startedAt: string;
}

export function sessionKey(userId: string, query: string): string {
  return `lms.practice.v1.${userId}.${query}`;
}

/** A saved session if it is whole, current and fresh; else null. Pure. */
export function parseSession(raw: string | null, now: number = Date.now()): SavedSession | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const saved = value as Partial<SavedSession>;
  if (
    saved.v !== 1 ||
    !Array.isArray(saved.questions) ||
    saved.questions.length === 0 ||
    !Array.isArray(saved.keys) ||
    typeof saved.seed !== 'number' ||
    !saved.rules ||
    typeof saved.clientId !== 'string' ||
    typeof saved.startedAt !== 'string' ||
    !Array.isArray(saved.results) ||
    !Array.isArray(saved.sent) ||
    !Array.isArray(saved.skipped)
  ) {
    return null;
  }
  const started = Date.parse(saved.startedAt);
  if (!Number.isFinite(started) || now - started > MAX_AGE_MS) return null;
  const index = Number.isInteger(saved.index) ? (saved.index as number) : 0;
  return {
    ...(saved as SavedSession),
    drafts: saved.drafts && typeof saved.drafts === 'object' ? saved.drafts : {},
    index: Math.max(0, Math.min(saved.questions.length - 1, index)),
  };
}

export function readSession(key: string): SavedSession | null {
  try {
    return parseSession(window.sessionStorage.getItem(key));
  } catch {
    return null;
  }
}

export function writeSession(key: string, session: SavedSession): void {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(session));
  } catch {
    // Full or blocked: the session still works, it just cannot resume.
  }
}

export function clearSession(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}
