'use client';

import {useEffect, useRef} from 'react';
import type {Socket} from 'socket.io-client';
import {ask, connectLive} from '@/lib/live/client';
import {
  EVENT,
  type DeadlineChanged,
  type ExamEnded,
  type ExamJoinResult,
  type ExamMessage,
} from '@/lib/live/protocol';

/**
 * The exam screen's half of the live protocol (spec §15).
 *
 * The lobby's socket dies with the lobby page, so the browser that is
 * actually writing the paper opens its own and says who it is again. Without
 * this the exam room is empty for the whole exam: the control room's progress
 * never moves, and "Extend time", "Message all", "Submit now" and "End exam
 * for all" reach nobody.
 *
 * The heartbeat is the only thing sent on a timer. Answers do not go through
 * here — they are saved over HTTP with an IndexedDB buffer behind them
 * (spec §10.2), because a websocket is the wrong place to put the one thing
 * in this application that must never be lost.
 *
 * Everything this hook receives is an instruction from the server. It reports
 * progress and obeys; it never decides that the exam has ended or what the
 * deadline is.
 */

const HEARTBEAT_MS = 5000;

export interface LiveExamHooks {
  liveExamId: string | null;
  realtimeUrl: string;
  /** Read at each beat, so the hook never re-subscribes as answers change. */
  progress: () => {answered: number; total: number; fullscreen: boolean};
  onDeadline: (deadlineAt: string, serverNow: string, personal: boolean) => void;
  onMessage: (text: string) => void;
  onPaused: (paused: boolean) => void;
  onClosed: (ended: ExamEnded) => void;
}

export function useLiveExam({
  liveExamId,
  realtimeUrl,
  progress,
  onDeadline,
  onMessage,
  onPaused,
  onClosed,
}: LiveExamHooks): void {
  // Handlers change on every render; the socket must not. Each is read
  // through a ref so the effect below depends on the exam alone.
  const latest = useRef({progress, onDeadline, onMessage, onPaused, onClosed});
  latest.current = {progress, onDeadline, onMessage, onPaused, onClosed};

  useEffect(() => {
    if (!liveExamId) return;

    let socket: Socket | null = null;
    let beat: number | null = null;
    let stopped = false;

    const join = async (live: Socket) => {
      const result = await ask<ExamJoinResult>(live, EVENT.examJoin, {liveExamId});
      if (stopped || !result.ok) return;

      // A reconnecting student gets the clock they are owed, which an
      // individual extension may have moved (spec §15).
      if (result.deadlineAt) {
        latest.current.onDeadline(result.deadlineAt, result.serverNow, false);
      }
      latest.current.onPaused(result.paused);
    };

    socket = connectLive(realtimeUrl);

    // Also fires on every reconnect, so a student who loses the network in
    // the hall rejoins the room by itself and turns green again upstairs.
    socket.on('connect', () => {
      void join(socket!).catch(() => undefined);
    });

    socket.on(EVENT.examDeadline, (payload: DeadlineChanged) => {
      latest.current.onDeadline(payload.deadlineAt, payload.serverNow, payload.personal);
    });
    socket.on(EVENT.examMessage, (payload: ExamMessage) => {
      latest.current.onMessage(payload.text);
    });
    socket.on(EVENT.examPaused, () => latest.current.onPaused(true));
    socket.on(EVENT.examResumed, (payload: DeadlineChanged) => {
      if (payload?.deadlineAt) {
        latest.current.onDeadline(payload.deadlineAt, payload.serverNow, false);
      }
      latest.current.onPaused(false);
    });
    socket.on(EVENT.examSubmitted, (payload: ExamEnded) => latest.current.onClosed(payload));

    beat = window.setInterval(() => {
      if (!socket?.connected) return;
      const now = latest.current.progress();
      socket.emit(EVENT.heartbeat, {...now, currentSection: null});
    }, HEARTBEAT_MS);

    return () => {
      stopped = true;
      if (beat !== null) window.clearInterval(beat);
      socket?.removeAllListeners();
      socket?.close();
    };
  }, [liveExamId, realtimeUrl]);
}
