'use client';

import type {SavedAnswer} from './types';

/**
 * The local answer buffer (spec §16, "zero answer loss").
 *
 * Every answer is written to IndexedDB before it is sent, and deleted only
 * once the server has acknowledged it. A dropped connection, a closed lid or a
 * crashed tab therefore leaves the answers on the machine, and the next load
 * of the same attempt flushes them.
 *
 * IndexedDB rather than localStorage because it survives a tab crash the same
 * way but is not capped at a few megabytes, and a Q8 answer is real text.
 *
 * Everything here fails soft. A browser with IndexedDB disabled, a private
 * window, a quota refusal — none of it may stop a student answering, because
 * the server-side autosave is the real guarantee and this is the belt to its
 * braces.
 */

const DB_NAME = 'hsc-it-exam';
const STORE = 'pending';
const VERSION = 1;

export interface BufferedAnswer {
  /** `${attemptId}:${questionId}` — one pending answer per question. */
  key: string;
  attemptId: string;
  questionId: string;
  answer: SavedAnswer;
  markedReview?: boolean;
  at: number;
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, {keyPath: 'key'}).createIndex('attemptId', 'attemptId');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      transaction.oncomplete = () => db.close();
    } catch {
      resolve(null);
    }
  });
}

export function bufferKey(attemptId: string, questionId: string): string {
  return `${attemptId}:${questionId}`;
}

/** Records an answer as not-yet-acknowledged. */
export async function rememberAnswer(entry: Omit<BufferedAnswer, 'key' | 'at'>): Promise<void> {
  await withStore('readwrite', (store) =>
    store.put({
      ...entry,
      key: bufferKey(entry.attemptId, entry.questionId),
      at: Date.now(),
    } satisfies BufferedAnswer),
  );
}

/** Drops the answers the server has confirmed. */
export async function forgetAnswers(
  attemptId: string,
  questionIds: readonly string[],
): Promise<void> {
  for (const questionId of questionIds) {
    await withStore('readwrite', (store) => store.delete(bufferKey(attemptId, questionId)));
  }
}

/** Everything still unacknowledged for this attempt, oldest first. */
export async function pendingAnswers(attemptId: string): Promise<BufferedAnswer[]> {
  const all = await withStore<BufferedAnswer[]>('readonly', (store) => store.getAll());
  if (!all) return [];
  return all
    .filter((entry) => entry.attemptId === attemptId)
    .sort((left, right) => left.at - right.at);
}

/** Clears a finished attempt, so a shared lab PC keeps nobody's answers. */
export async function clearAttempt(attemptId: string): Promise<void> {
  const all = await pendingAnswers(attemptId);
  await forgetAnswers(
    attemptId,
    all.map((entry) => entry.questionId),
  );
}
