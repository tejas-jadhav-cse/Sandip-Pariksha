/**
 * Every fixed measurement the board-style exam screen uses (spec §10.1).
 *
 * In one file because the final layout will be matched to screenshots of the
 * MSBSHSE IT exam software when we get them (TODO.md), and when that happens
 * the edit should be to a table of numbers rather than a hunt through six
 * components.
 *
 * The reference canvas is 1440 × 900 (design/ExamScreen.dc.html) and the floor
 * is 1024 × 768, which is what the college's lab PCs run.
 */

export const EXAM_LAYOUT = {
  /** Smallest screen the exam will open on (spec §10.1). */
  minWidth: 1024,
  minHeight: 768,

  topBarHeight: 64,
  warningBarHeight: 44,
  sectionTabsHeight: 48,
  paletteWidth: 320,

  /** Palette buttons and the footer actions: 44px for a lab mouse, and touch. */
  controlHeight: 44,
  footerButtonHeight: 40,
  paletteColumns: 5,

  /** The answer box for Q7 and Q8. */
  editorHeight: 260,
  codeLines: 20,

  /** Below this many seconds the clock turns red (spec §10.1). */
  clockWarningSeconds: 5 * 60,
} as const;

/**
 * The exam palette's status colours (spec §10.3).
 *
 * The only raw hex in the application. They are not theme tokens because they
 * are not ours to re-theme: a student who has practised on this palette has to
 * find the same five colours in the board's own software in February, and a
 * dark mode that helpfully recoloured "answered" would be teaching them
 * something false.
 */
export const EXAM_PALETTE = {
  answered: '#198100',
  notAnswered: '#C9303A',
  notVisited: '#E2E2E2',
  marked: '#6B187C',
  answeredMarkedRing: '#64AF4C',
} as const;

export type PaletteStatus = 'answered' | 'notAnswered' | 'notVisited' | 'marked' | 'answeredMarked';

export interface PaletteLook {
  background: string;
  color: string;
  radius: string;
  /** The inner ring that says "answered as well as marked". */
  ring: string | null;
}

/** How each status is drawn: square or circle, and in which colour. */
export const PALETTE_LOOK: Record<PaletteStatus, PaletteLook> = {
  answered: {background: EXAM_PALETTE.answered, color: '#FFFFFF', radius: '6px', ring: null},
  notAnswered: {background: EXAM_PALETTE.notAnswered, color: '#FFFFFF', radius: '6px', ring: null},
  notVisited: {background: EXAM_PALETTE.notVisited, color: '#000000', radius: '6px', ring: null},
  marked: {background: EXAM_PALETTE.marked, color: '#FFFFFF', radius: '50%', ring: null},
  answeredMarked: {
    background: EXAM_PALETTE.marked,
    color: '#FFFFFF',
    radius: '50%',
    ring: `inset 0 0 0 3px ${EXAM_PALETTE.answeredMarkedRing}`,
  },
};

/** The accent, as a literal: the current-question ring sits beside the §10.3 colours. */
export const CURRENT_RING = '#1B1B1B';

/**
 * The box-shadow a palette button carries (spec §10.1, §10.3).
 *
 * The current question gets a white inner ring and an accent outer ring. The
 * accent alone, inset, vanished on the dark purple and green cells; the white
 * line inside it shows on every status colour and the outer ring on the white
 * palette around it. "Answered and marked" keeps its green ring inside both.
 */
export function paletteShadow(status: PaletteStatus, isCurrent: boolean): string | undefined {
  const look = PALETTE_LOOK[status];
  if (!isCurrent) return look.ring ?? undefined;
  const rings = [`inset 0 0 0 2px #FFFFFF`];
  if (look.ring) rings.push(`inset 0 0 0 5px ${EXAM_PALETTE.answeredMarkedRing}`);
  rings.push(`0 0 0 3px ${CURRENT_RING}`);
  return rings.join(', ');
}

/**
 * One question's status in the palette.
 *
 * "Answered and marked" is its own status rather than a flag on top of
 * "marked", because the board's software tells a student those answers WILL be
 * evaluated — the difference matters to them in the last five minutes.
 */
export function paletteStatus(question: {
  answered: boolean;
  markedReview: boolean;
  visited: boolean;
}): PaletteStatus {
  if (question.markedReview) return question.answered ? 'answeredMarked' : 'marked';
  if (question.answered) return 'answered';
  return question.visited ? 'notAnswered' : 'notVisited';
}

/** hh:mm:ss, which is what the board's timer box shows (spec §10.1). */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const pad = (value: number) => String(value).padStart(2, '0');
  return [
    pad(Math.floor(seconds / 3600)),
    pad(Math.floor((seconds % 3600) / 60)),
    pad(seconds % 60),
  ].join(':');
}
