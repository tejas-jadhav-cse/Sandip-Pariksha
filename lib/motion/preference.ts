/**
 * The device's Reduce motion choice (D-153). Pure and DOM-free except for the
 * two functions that take a document or window, so it unit-tests in Node.
 *
 * - `system` (default): follow the operating system's Reduce Motion setting.
 * - `reduce`: reduce motion on this device whatever the OS says.
 * - `full`: play the app's own motion even when the OS asks for less. Astryx
 *   components still follow the OS (Astryx lets no app loosen it), so this
 *   only affects the app's own animations.
 *
 * Stored in localStorage (on the device, not the account): a lab PC shared by
 * forty students should not carry one student's choice to the next, and a
 * phone keeps its owner's choice.
 */

export const MOTION_PREFERENCES = ['system', 'reduce', 'full'] as const;
export type MotionPreference = (typeof MOTION_PREFERENCES)[number];

/** localStorage key. */
export const MOTION_STORAGE_KEY = 'sp-motion';
/** Attribute on <html> the CSS reads (lib/motion/motion.css). */
export const MOTION_ATTRIBUTE = 'data-motion';
/**
 * Astryx's own mark for "reduce motion for everyone" (a theme's
 * `reducedMotion: 'always'`). Its script animator (sheets, layout glides,
 * gestures) reads it on <html>. Not a public API yet — see D-153.
 */
export const ASTRYX_REDUCED_MOTION_ATTRIBUTE = 'data-astryx-reduced-motion';
/**
 * Entrances that play once per browser session (D-156): the keys already
 * played, space-separated, in sessionStorage and on <html data-motion-seen>,
 * which motion.css reads to switch those entrances off.
 */
export const MOTION_SEEN_STORAGE_KEY = 'sp-motion-seen';
export const MOTION_SEEN_ATTRIBUTE = 'data-motion-seen';
export const MOTION_ONCE_KEYS = ['home', 'activity'] as const;
export type MotionOnceKey = (typeof MOTION_ONCE_KEYS)[number];

/** Adds `key` to a space-separated list, once. */
export function addSeenKey(list: string | null, key: string): string {
  const keys = (list ?? '').split(' ').filter(Boolean);
  return keys.includes(key) ? keys.join(' ') : [...keys, key].join(' ');
}

/** Fired on window when the preference changes on this page. */
export const MOTION_CHANGE_EVENT = 'sp-motion-change';

export function parseMotionPreference(value: unknown): MotionPreference {
  return typeof value === 'string' && (MOTION_PREFERENCES as readonly string[]).includes(value)
    ? (value as MotionPreference)
    : 'system';
}

/** Whether motion is reduced, given the choice and the OS setting. */
export function resolveReducedMotion(pref: MotionPreference, osReduces: boolean): boolean {
  if (pref === 'reduce') return true;
  if (pref === 'full') return false;
  return osReduces;
}

/** Writes the choice onto <html>: our attribute, and Astryx's mark when reducing. */
export function applyMotionPreference(root: HTMLElement, pref: MotionPreference): void {
  if (pref === 'system') root.removeAttribute(MOTION_ATTRIBUTE);
  else root.setAttribute(MOTION_ATTRIBUTE, pref);
  if (pref === 'reduce') root.setAttribute(ASTRYX_REDUCED_MOTION_ATTRIBUTE, '');
  else root.removeAttribute(ASTRYX_REDUCED_MOTION_ATTRIBUTE);
}

/**
 * Inline <head> script: applies the stored choice before first paint, so a
 * page never plays an entrance the person turned off. Kept tiny and
 * self-contained (no imports run before hydration). The CSP allows inline
 * scripts (docker/Caddyfile).
 */
export const MOTION_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem(${JSON.stringify(
  MOTION_STORAGE_KEY,
)});var r=document.documentElement;if(p==='reduce'||p==='full'){r.setAttribute(${JSON.stringify(
  MOTION_ATTRIBUTE,
)},p)}if(p==='reduce'){r.setAttribute(${JSON.stringify(ASTRYX_REDUCED_MOTION_ATTRIBUTE)},'')}var s=sessionStorage.getItem(${JSON.stringify(
  MOTION_SEEN_STORAGE_KEY,
)});if(s){r.setAttribute(${JSON.stringify(MOTION_SEEN_ATTRIBUTE)},s)}}catch(e){}})();`;
