'use client';

import {useEffect, useState} from 'react';
import {DesktopOnly} from './DesktopOnly';
import {ExamScreen} from './ExamScreen';
import {Instructions} from './Instructions';
import {EXAM_LAYOUT} from './layout';
import type {ExamPaperView} from './types';

/**
 * What a student meets at `/s/exam/<attemptId>`: the guard, the instructions,
 * then the paper (spec §10.1).
 *
 * The size check runs in the browser because only the browser knows. A server
 * can guess from a user-agent and will be wrong about a tablet with a keyboard
 * and about a laptop in a narrow window — and being wrong here means either
 * refusing a student their exam or handing a phone a paper it cannot show.
 *
 * It renders nothing until it has measured, rather than flashing the exam and
 * then yanking it away.
 */

type Fit = 'unknown' | 'ok' | 'tooSmall';

export function ExamEntry({
  paper,
  durationMin,
  skipInstructions = false,
  live = null,
}: {
  paper: ExamPaperView;
  durationMin: number | null;
  /** Set only for a live exam: the socket that carries a teacher's orders. */
  live?: {liveExamId: string; realtimeUrl: string} | null;
  /**
   * A live exam goes straight to the paper. The lobby already showed the
   * board's rules and took the "I have read" tick, and every screen in the
   * hall has to turn over at the same moment — an instructions page with a
   * button on it would start forty students at forty different times while
   * their clocks ran (spec §15).
   */
  skipInstructions?: boolean;
}) {
  const [fit, setFit] = useState<Fit>('unknown');
  // A paper already under way skips the instructions too. A student who
  // refreshed, or whose browser crashed, is in the middle of an exam with a
  // clock running — making them read the rules again costs them seconds they
  // do not have, and they have already agreed to them.
  const [started, setStarted] = useState(
    () =>
      skipInstructions ||
      paper.sections.some((section) => section.questions.some((question) => question.visited)),
  );

  useEffect(() => {
    const measure = () => {
      const bigEnough =
        window.innerWidth >= EXAM_LAYOUT.minWidth && window.innerHeight >= EXAM_LAYOUT.minHeight;
      // A touch-primary device is out even when it is wide enough: the board's
      // software is a desktop application and this has to be practice for it.
      const touchPrimary =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

      setFit(bigEnough && !touchPrimary ? 'ok' : 'tooSmall');
    };

    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  if (fit === 'unknown') return null;

  if (fit === 'tooSmall') {
    return (
      <DesktopOnly
        title={paper.title}
        marks={paper.totalMarks}
        minWidth={EXAM_LAYOUT.minWidth}
        minHeight={EXAM_LAYOUT.minHeight}
      />
    );
  }

  if (!started) {
    return (
      <Instructions paper={paper} durationMin={durationMin} onStart={() => setStarted(true)} />
    );
  }

  return <ExamScreen paper={paper} live={live} />;
}
