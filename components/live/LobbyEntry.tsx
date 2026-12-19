'use client';

import {DesktopOnly} from '@/components/exam/DesktopOnly';
import {EXAM_LAYOUT} from '@/components/exam/layout';
import {useExamFit} from '@/components/exam/useExamFit';
import {Lobby} from './Lobby';

/**
 * The size guard, in front of the lobby (spec §12.2).
 *
 * A live exam is the one place where finding out about a too-small screen at
 * 10:30 would be a disaster, so the check happens at the lobby door rather
 * than when the paper opens. A student on a phone is told here, with their
 * exam code, while there is still time to find a desktop.
 *
 * The machine is judged by its screen and pointer, not by the window: a lab
 * PC in a maximised browser has less than 768 px of page height until the
 * paper goes full screen (`fitsExam`).
 */

export function LobbyEntry({
  code,
  title,
  marks,
  realtimeUrl,
  student,
  rules,
  college,
}: {
  code: string;
  title: string;
  marks: number;
  realtimeUrl: string;
  student: {name: string; prn: string; className: string};
  rules: {warningLimit: number; autoSubmitOnLimit: boolean};
  college: string;
}) {
  const fit = useExamFit();

  if (fit === 'unknown') return null;

  if (fit === 'tooSmall') {
    return (
      <DesktopOnly
        title={title ? `${title} · ${code}` : code}
        marks={marks}
        minWidth={EXAM_LAYOUT.minWidth}
        minHeight={EXAM_LAYOUT.minHeight}
      />
    );
  }

  return (
    <Lobby
      code={code}
      realtimeUrl={realtimeUrl}
      student={student}
      rules={rules}
      college={college}
    />
  );
}
