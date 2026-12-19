'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {clearAttempt, forgetAnswers, pendingAnswers, rememberAnswer} from './buffer';
import type {IntegrityReport} from './integrity';
import {secondsLeftOn} from './timing';
import type {SavedAnswer} from './types';

/**
 * Talking to the server during an exam (spec §10.2, §11).
 *
 * Three jobs, and one rule running through them: an answer is never only in
 * the page. It goes into IndexedDB first, then to the server, and is forgotten
 * locally only once the server says it has it.
 *
 * - debounced save on every change (800 ms), plus a sweep every ten seconds
 * - a flush of whatever is buffered, on reconnect and before the page unloads
 * - integrity events, posted as they happen
 *
 * The server is authoritative about the clock. The page asks for the offset
 * once at load and applies it to every countdown, so a student whose Windows
 * clock is forty minutes out still gets the right amount of time.
 */

const DEBOUNCE_MS = 800;
const SWEEP_MS = 10_000;

export interface PendingWrite {
  questionId: string;
  answer?: SavedAnswer;
  markedReview?: boolean;
  visited?: boolean;
  timeSpentS?: number;
}

export type SyncState = 'idle' | 'saving' | 'offline' | 'closed';

export function useExamSync({
  attemptId,
  onClosed,
}: {
  attemptId: string;
  /** The server says the paper is already submitted — stop writing to it. */
  onClosed: () => void;
}) {
  const [state, setState] = useState<SyncState>('idle');
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const queue = useRef(new Map<string, PendingWrite>());
  const timer = useRef<number | null>(null);
  const inFlight = useRef(false);
  const closed = useRef(false);

  const send = useCallback(async (): Promise<void> => {
    if (closed.current || inFlight.current || queue.current.size === 0) return;

    const batch = [...queue.current.values()];
    queue.current.clear();
    inFlight.current = true;
    setState('saving');

    try {
      const response = await fetch(`/api/attempts/${attemptId}/save`, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({answers: batch}),
      });

      if (response.status === 409) {
        closed.current = true;
        setState('closed');
        onClosed();
        return;
      }
      if (!response.ok) throw new Error(String(response.status));

      await forgetAnswers(
        attemptId,
        batch.map((entry) => entry.questionId),
      );
      setState('idle');
      setSavedAt(Date.now());
    } catch {
      // Put them back, oldest first, so nothing is lost to a dropped request.
      for (const entry of batch) {
        const existing = queue.current.get(entry.questionId);
        queue.current.set(entry.questionId, {...entry, ...existing});
      }
      setState('offline');
    } finally {
      inFlight.current = false;
    }
  }, [attemptId, onClosed]);

  /** Queues one write: buffered locally at once, sent after the debounce. */
  const save = useCallback(
    (write: PendingWrite) => {
      if (closed.current) return;

      const existing = queue.current.get(write.questionId);
      queue.current.set(write.questionId, {
        ...existing,
        ...write,
        // Seconds accumulate rather than overwrite: the server increments.
        timeSpentS: (existing?.timeSpentS ?? 0) + (write.timeSpentS ?? 0),
      });

      if (write.answer) {
        void rememberAnswer({
          attemptId,
          questionId: write.questionId,
          answer: write.answer,
          markedReview: write.markedReview,
        });
      }

      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void send(), DEBOUNCE_MS);
    },
    [attemptId, send],
  );

  /** Everything at once — before a submit, or when the tab comes back. */
  const flush = useCallback(async (): Promise<void> => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    await send();
  }, [send]);

  // The sweep. Ten seconds, whether or not anything changed: a save that
  // failed while the lab's wifi dropped gets another chance every ten seconds
  // rather than waiting for the student to touch something.
  useEffect(() => {
    const id = window.setInterval(() => void send(), SWEEP_MS);
    return () => window.clearInterval(id);
  }, [send]);

  // Whatever an earlier session left behind, as soon as this one starts.
  useEffect(() => {
    void (async () => {
      const buffered = await pendingAnswers(attemptId);
      if (buffered.length === 0) return;
      for (const entry of buffered) {
        queue.current.set(entry.questionId, {
          questionId: entry.questionId,
          answer: entry.answer,
          markedReview: entry.markedReview,
        });
      }
      await send();
    })();
  }, [attemptId, send]);

  // Coming back from a dropped connection, and the last chance before unload.
  useEffect(() => {
    const online = () => void send();
    const hidden = () => {
      if (document.visibilityState === 'hidden') void send();
    };
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [send]);

  const report = useCallback(
    async (event: IntegrityReport): Promise<{warnings: number; autoSubmitted: boolean} | null> => {
      try {
        const response = await fetch(`/api/attempts/${attemptId}/events`, {
          method: 'POST',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify(event),
        });
        if (!response.ok) return null;
        return (await response.json()) as {warnings: number; autoSubmitted: boolean};
      } catch {
        // An event that could not be reported is not worth failing a paper
        // over; the warning count lives on the server and it simply did not
        // hear about this one.
        return null;
      }
    },
    [attemptId],
  );

  const submit = useCallback(async (): Promise<boolean> => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    const batch = [...queue.current.values()];
    queue.current.clear();

    try {
      const response = await fetch(`/api/attempts/${attemptId}/submit`, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: JSON.stringify({answers: batch}),
      });
      if (!response.ok) throw new Error(String(response.status));
      closed.current = true;
      await clearAttempt(attemptId);
      return true;
    } catch {
      // Not submitted: the writes that rode along go back in the queue, so a
      // retry — or the next save — still carries them.
      for (const entry of batch) {
        const existing = queue.current.get(entry.questionId);
        queue.current.set(entry.questionId, {...entry, ...existing});
      }
      return false;
    }
  }, [attemptId]);

  return {state, savedAt, save, flush, report, submit};
}

/**
 * The countdown, against the server's clock.
 *
 * The browser's own clock is never trusted for anything but measuring elapsed
 * time: the offset is taken once at load, from the `serverNow` that came with
 * the paper, and the deadline is the server's.
 */
export function useCountdown(
  deadlineAt: string | null,
  serverNow: string,
  /**
   * A paused live exam: the clock on the screen stops where it is. The
   * server moves the deadline on by the pause when it resumes (spec §15) and
   * the new one arrives with `exam:resumed`.
   */
  isFrozen = false,
): number | null {
  // Taken when the server's time arrives — at load, and again with each new
  // deadline — never on an ordinary re-render, when `serverNow` is old news.
  const offset = useRef({serverNow, ms: Date.now() - new Date(serverNow).getTime()});
  if (offset.current.serverNow !== serverNow) {
    offset.current = {serverNow, ms: Date.now() - new Date(serverNow).getTime()};
  }
  const [left, setLeft] = useState<number | null>(() =>
    secondsLeftOn(deadlineAt, offset.current.ms, Date.now()),
  );

  useEffect(() => {
    if (isFrozen) return;
    setLeft(secondsLeftOn(deadlineAt, offset.current.ms, Date.now()));
    if (!deadlineAt) return;
    const id = window.setInterval(
      () => setLeft(secondsLeftOn(deadlineAt, offset.current.ms, Date.now())),
      1000,
    );
    return () => window.clearInterval(id);
  }, [deadlineAt, serverNow, isFrozen]);

  return left;
}
