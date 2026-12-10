'use client';

/**
 * Anti-cheating measures in the browser (spec §11).
 *
 * Read the honest limits first, because they are the point: a browser cannot
 * stop dev tools, cannot stop a screenshot, and cannot see the phone on the
 * desk. Everything here raises the cost of casual cheating and creates a
 * record a teacher can look at. It is not a lockdown, and the README says so.
 * `lockdownRequired` (Safe Exam Browser) is Phase 2 and is the only thing that
 * would change that.
 *
 * What this module will not do is decide anything. It reports; the server
 * counts the warnings and ends the paper (spec §11, `lib/attempts/exam.ts`).
 * A student who edits this file out of the page gains nothing they could not
 * have gained by closing the laptop — the deadline job still submits.
 */

export type IntegrityKind =
  | 'FULLSCREEN_EXIT'
  | 'TAB_SWITCH'
  | 'WINDOW_BLUR'
  | 'COPY'
  | 'PASTE'
  | 'CONTEXT_MENU'
  | 'DEVTOOLS'
  | 'BLOCKED_KEY';

export interface IntegrityReport {
  type: IntegrityKind;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

export interface IntegrityHandlers {
  /** Called for every event, warning or not. */
  onEvent: (report: IntegrityReport) => void;
  /** Called when the student leaves or returns to full screen. */
  onFullscreen: (isFullscreen: boolean) => void;
}

/** Keystrokes an exam has no use for (spec §11). */
const BLOCKED = new Set(['F12', 'PrintScreen']);

function isBlockedCombo(event: KeyboardEvent): boolean {
  const ctrl = event.ctrlKey || event.metaKey;
  if (!ctrl) return BLOCKED.has(event.key);

  const key = event.key.toLowerCase();
  if (event.shiftKey && ['i', 'j', 'c'].includes(key)) return true;
  if (['u', 's', 'p'].includes(key)) return true;

  // Ctrl+A outside the student's own answer box selects the paper.
  if (key === 'a') return !isOwnInput(event.target);
  return false;
}

function isOwnInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA';
}

export async function enterFullscreen(): Promise<boolean> {
  try {
    await document.documentElement.requestFullscreen();
    return true;
  } catch {
    // Refused (no user gesture, or a policy): the lobby and the instructions
    // page both ask again rather than pretending it worked.
    return false;
  }
}

export function isFullscreen(): boolean {
  return document.fullscreenElement !== null;
}

/**
 * Attaches every measure and returns the function that removes them again.
 *
 * Deliberately one function: an exam screen that attached half of these and
 * forgot to detach them would leave a student's own browser crippled after
 * they submitted.
 */
export function watchIntegrity(handlers: IntegrityHandlers): () => void {
  const {onEvent, onFullscreen} = handlers;
  let leftAt: number | null = null;
  let lastAwayAt = 0;

  /** Leaving full screen, switching tab and blurring are one event, not three. */
  const away = (type: IntegrityKind, meta?: Record<string, unknown>) => {
    const now = Date.now();
    if (now - lastAwayAt < 1000) return;
    lastAwayAt = now;
    onEvent({type, meta});
  };

  const onFullscreenChange = () => {
    const full = isFullscreen();
    onFullscreen(full);

    if (!full) {
      leftAt = Date.now();
      away('FULLSCREEN_EXIT');
      return;
    }
    if (leftAt !== null) {
      onEvent({type: 'FULLSCREEN_EXIT', durationMs: Date.now() - leftAt, meta: {returned: true}});
      leftAt = null;
    }
  };

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') away('TAB_SWITCH');
  };

  const onBlur = () => away('WINDOW_BLUR');

  const block = (type: IntegrityKind) => (event: Event) => {
    event.preventDefault();
    onEvent({type});
  };

  // Paste is blocked everywhere, including inside the answer box: an answer
  // pasted from another window is the thing this is for (spec §11).
  const onCopy = block('COPY');
  const onCut = block('COPY');
  const onPaste = block('PASTE');
  const onContextMenu = block('CONTEXT_MENU');

  const onSelectStart = (event: Event) => {
    if (isOwnInput(event.target)) return;
    event.preventDefault();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isBlockedCombo(event)) return;
    event.preventDefault();
    onEvent({type: 'BLOCKED_KEY', meta: {key: event.key, ctrl: event.ctrlKey || event.metaKey}});
  };

  // Dev tools, by the window-size gap they open up. A heuristic, and it says
  // so: a docked panel changes outerWidth - innerWidth by its own width.
  let devtoolsSeen = false;
  const probe = window.setInterval(() => {
    const gap = Math.max(
      window.outerWidth - window.innerWidth,
      window.outerHeight - window.innerHeight,
    );
    const open = gap > 200;
    if (open && !devtoolsSeen) {
      devtoolsSeen = true;
      onEvent({type: 'DEVTOOLS', meta: {gap}});
    }
    if (!open) devtoolsSeen = false;
  }, 2000);

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('blur', onBlur);
  document.addEventListener('copy', onCopy);
  document.addEventListener('cut', onCut);
  document.addEventListener('paste', onPaste);
  document.addEventListener('contextmenu', onContextMenu);
  document.addEventListener('selectstart', onSelectStart);
  document.addEventListener('keydown', onKeyDown, {capture: true});

  return () => {
    window.clearInterval(probe);
    document.removeEventListener('fullscreenchange', onFullscreenChange);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('copy', onCopy);
    document.removeEventListener('cut', onCut);
    document.removeEventListener('paste', onPaste);
    document.removeEventListener('contextmenu', onContextMenu);
    document.removeEventListener('selectstart', onSelectStart);
    document.removeEventListener('keydown', onKeyDown, {capture: true});
  };
}
