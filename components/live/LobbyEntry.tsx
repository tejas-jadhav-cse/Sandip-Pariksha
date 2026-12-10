'use client';

import {useEffect, useState} from 'react';
import {DesktopOnly} from '@/components/exam/DesktopOnly';
import {EXAM_LAYOUT} from '@/components/exam/layout';
import {Lobby} from './Lobby';

/**
 * The size guard, in front of the lobby (spec §12.2).
 *
 * A live exam is the one place where finding out about a too-small screen at
 * 10:30 would be a disaster, so the check happens at the lobby door rather
 * than when the paper opens. A student on a phone is told here, with their
 * exam code, while there is still time to find a desktop.
 */

type Fit = 'unknown' | 'ok' | 'tooSmall';

export function LobbyEntry({
  code,
  title,
  marks,
  realtimeUrl,
  student,
}: {
  code: string;
  title: string;
  marks: number;
  realtimeUrl: string;
  student: {name: string; prn: string; className: string};
}) {
  const [fit, setFit] = useState<Fit>('unknown');

  useEffect(() => {
    const measure = () => {
      const bigEnough =
        window.innerWidth >= EXAM_LAYOUT.minWidth && window.innerHeight >= EXAM_LAYOUT.minHeight;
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
        title={`${title} · ${code}`}
        marks={marks}
        minWidth={EXAM_LAYOUT.minWidth}
        minHeight={EXAM_LAYOUT.minHeight}
      />
    );
  }

  return <Lobby code={code} realtimeUrl={realtimeUrl} student={student} />;
}
