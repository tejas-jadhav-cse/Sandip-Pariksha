import {getEnv} from './env';
import type {SlipBranding} from './pdf/slips';
import {SETTING_DEFAULTS, getSetting} from './settings';

/**
 * The product's name, in one place (Phase 2 §G1.3).
 *
 * The name is not final, so nothing else in the app spells it out. Each value
 * is resolved the same way: the super admin's setting if it is not empty,
 * else the environment variable, else the built-in default. A rename is then
 * one setting (or one line of `.env`) and a reload — the page title, the
 * sign-in page, the sidebar, the PDFs, the PWA manifest and the favicon all
 * read from here.
 *
 * The creator credit is NOT resolved: it is a constant, not a setting, so it
 * cannot be switched off from the settings screen.
 */

export {CREATOR, CREATOR_LINKEDIN, ROADMAP_CREDITS} from './credits';

/** The campus photo beside every sign-in form (owner, 21 Dec 2026, D-161). */
export const CAMPUS_PHOTO = '/images/campus.webp';

export const DEFAULT_BRANDING = {
  appName: 'IT Practice',
  shortName: 'IT Practice',
  tagline: 'Practise IT the way the board tests it.',
} as const;

export interface Branding {
  appName: string;
  shortName: string;
  tagline: string;
  /** A served path (`/branding/logo.png`) or an https URL; null draws a monogram. */
  logoPath: string | null;
  collegeName: string;
}

function pick(...values: (string | undefined | null)[]): string {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

/** Only a root-relative path or an https URL; anything else is ignored. */
export function safeLogoPath(value: string): string | null {
  if (/^\/(?!\/)[\w./-]+$/.test(value) && !value.includes('..')) return value;
  if (/^https:\/\/[^\s"'<>]+$/.test(value)) return value;
  return null;
}

/** Pure, for tests: settings over environment over the built-in default. */
export function resolveBranding(
  settings: {
    appName: string;
    shortName: string;
    tagline: string;
    logoPath: string;
    collegeName: string;
  },
  env: {APP_NAME?: string; APP_SHORT_NAME?: string; APP_TAGLINE?: string; APP_LOGO_PATH?: string},
): Branding {
  const appName = pick(settings.appName, env.APP_NAME, DEFAULT_BRANDING.appName);
  return {
    appName,
    // A short name nobody set is the full name, not someone else's default.
    shortName: pick(settings.shortName, env.APP_SHORT_NAME, appName),
    tagline: pick(settings.tagline, env.APP_TAGLINE, DEFAULT_BRANDING.tagline),
    logoPath: safeLogoPath(pick(settings.logoPath, env.APP_LOGO_PATH)),
    collegeName: settings.collegeName,
  };
}

export async function getBranding(): Promise<Branding> {
  const [appName, shortName, tagline, logoPath, collegeName] = await Promise.all([
    getSetting('branding.appName'),
    getSetting('branding.shortName'),
    getSetting('branding.tagline'),
    getSetting('branding.logoPath'),
    getSetting('branding.collegeName'),
  ]);
  return resolveBranding({appName, shortName, tagline, logoPath, collegeName}, getEnv());
}

export {monogram} from './monogram';

/**
 * The college's name as the interface shows it.
 *
 * The super admin can rename the college in Settings, and every screen must
 * follow. But the message catalogues hold the name in each language (Marathi
 * script in mr.json), which the single setting cannot. So: while the setting
 * is empty or still the built-in default, the catalogue's translation is
 * shown; once the super admin types a name, that name is shown everywhere,
 * in every language — a proper noun the college chose.
 */
export function displayCollegeName(branding: Pick<Branding, 'collegeName'>, translated: string): string {
  const name = branding.collegeName.trim();
  if (!name || name === SETTING_DEFAULTS['branding.collegeName']) return translated;
  return name;
}

/**
 * What goes at the top of a printed slip (spec §13.6).
 *
 * The address comes from the environment because a slip that names the wrong
 * host is a slip nobody can sign in with.
 */
export async function slipBranding(): Promise<SlipBranding> {
  const branding = await getBranding();
  return {
    collegeName: branding.collegeName,
    appName: branding.appName,
    website: getEnv()
      .APP_URL.replace(/^https?:\/\//, '')
      .replace(/\/$/, ''),
  };
}
