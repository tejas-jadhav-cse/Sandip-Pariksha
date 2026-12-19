'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {DesktopOnly} from './DesktopOnly';
import {ExamScreen} from './ExamScreen';
import {Instructions} from './Instructions';
import {EXAM_LAYOUT} from './layout';
import type {ExamBrandView, ExamIntroView, ExamPaperView} from './types';
import {useExamFit} from './useExamFit';

/**
 * What a student meets at `/s/exam/<attemptId>`: the guard, the instructions,
 * then the paper (spec §10.1).
 *
 * The device check runs in the browser because only the browser knows, and it
 * judges the machine (its screen and pointer), not the window: a lab PC in a
 * maximised window is a lab PC (`fitsExam`). It renders nothing until it has
 * measured, rather than flashing the exam and then yanking it away.
 *
 * Once the paper is on the screen it stays there. Leaving full screen blurs
 * it behind "Back to full screen"; it never unmounts, because unmounting
 * reset the section, the visited and marked state and every answer typed
 * since the page loaded.
 *
 * Start on the instructions page starts the clock (`/api/attempts/:id/begin`)
 * and then refreshes the page, which is when the server first puts the
 * questions in it.
 */

export function ExamEntry({
  intro,
  paper,
  underWay,
  brand,
  live = null,
}: {
  intro: ExamIntroView;
  /** Null until the clock has started: a timed paper's questions wait for Start. */
  paper: ExamPaperView | null;
  /**
   * Straight to the paper: a live exam (every screen in the hall turns over at
   * once, spec §15) or a paper already under way — a student who refreshed
   * has a clock running and has agreed to the rules.
   */
  underWay: boolean;
  brand: ExamBrandView;
  /** Set only for a live exam: the socket that carries a teacher's orders. */
  live?: {liveExamId: string; realtimeUrl: string} | null;
}) {
  const router = useRouter();
  const fit = useExamFit();
  const [pressedStart, setPressedStart] = useState(false);
  const [problem, setProblem] = useState<'window' | 'failed' | null>(null);
  const [refreshing, startRefresh] = useTransition();

  const showPaper = paper !== null && (underWay || pressedStart);

  if (fit === 'unknown') return null;

  // Measured once, so a paper on the screen is never swapped for this.
  if (fit === 'tooSmall') {
    return (
      <DesktopOnly
        title={intro.title}
        marks={intro.totalMarks}
        minWidth={EXAM_LAYOUT.minWidth}
        minHeight={EXAM_LAYOUT.minHeight}
      />
    );
  }

  if (!showPaper || paper === null) {
    const begin = async (): Promise<void> => {
      setProblem(null);
      // An untimed paper is already in the page: nothing to start.
      if (paper !== null) {
        setPressedStart(true);
        return;
      }
      try {
        const response = await fetch(`/api/attempts/${intro.attemptId}/begin`, {
          method: 'POST',
        });
        const outcome = (await response.json().catch(() => null)) as
          | {ok: true}
          | {ok: false; reason: 'gone' | 'closed' | 'window'}
          | null;
        if (outcome?.ok) {
          setPressedStart(true);
          startRefresh(() => router.refresh());
          return;
        }
        if (outcome && outcome.reason === 'closed') {
          router.replace(`/s/result/${intro.attemptId}`);
          return;
        }
        setProblem(outcome?.reason === 'window' ? 'window' : 'failed');
      } catch {
        setProblem('failed');
      }
    };

    return (
      <Instructions
        intro={intro}
        onStart={begin}
        isStarting={refreshing || (pressedStart && paper === null)}
        problem={problem}
      />
    );
  }

  return <ExamScreen paper={paper} brand={brand} live={live} />;
}
