'use client';

import {useEffect, useState} from 'react';
import {fitsExam, readDeviceFacts} from './device';

export type ExamFit = 'unknown' | 'ok' | 'tooSmall';

/**
 * Whether this device can sit an exam, measured once in the browser
 * (`fitsExam`). 'unknown' until then, so a page renders nothing rather than
 * flashing the paper and yanking it away — or the reverse.
 *
 * Measured once on purpose: it is a question about the machine, and the
 * machine does not change when a student leaves full screen. Re-measuring on
 * resize used to swap a paper under way for the "open on a desktop" page.
 */
export function useExamFit(): ExamFit {
  const [fit, setFit] = useState<ExamFit>('unknown');
  useEffect(() => {
    setFit(fitsExam(readDeviceFacts()) ? 'ok' : 'tooSmall');
  }, []);
  return fit;
}
