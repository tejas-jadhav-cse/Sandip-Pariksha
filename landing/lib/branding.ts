/**
 * The product's name and logo on the landing page (D-167), never a literal.
 *
 * The LMS resolves its branding (lib/branding.ts: the super admin's setting,
 * else APP_NAME and friends, else the built-in default) and publishes it in
 * its web manifest. The landing page reads that manifest when it is built and
 * each time it revalidates — never on a visitor's request — so a rename in
 * Settings reaches this page within LANDING_REVALIDATE_SECONDS, and the page
 * itself makes no database call.
 *
 * If the LMS cannot be reached (a Docker build, say), the same environment
 * variables the LMS reads are used, then the same defaults.
 */

export interface LandingBranding {
  appName: string;
  shortName: string;
  tagline: string;
  /** A root-relative path in the LMS (`/brand-icon?size=192`) or an https URL. */
  logoSrc: string;
}

/** The same defaults as lib/branding.ts DEFAULT_BRANDING (a unit test keeps them equal). */
export const LANDING_DEFAULT_BRANDING = {
  appName: 'IT Practice',
  shortName: 'IT Practice',
  tagline: 'Practise IT the way the board tests it.',
} as const;

/** The LMS's generated monogram icon, used when no logo is set. */
export const DEFAULT_LOGO_SRC = '/brand-icon?size=192';

export const LANDING_REVALIDATE_SECONDS = 600;

function pick(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/** Only a root-relative path or an https URL (the LMS's own rule). */
export function safeLogoSrc(value: string): string | null {
  if (/^\/(?!\/)[\w./?=&-]+$/.test(value) && !value.includes('..')) return value;
  if (/^https:\/\/[^\s"'<>]+$/.test(value)) return value;
  return null;
}

type BrandingEnv = {
  APP_NAME?: string;
  APP_SHORT_NAME?: string;
  APP_TAGLINE?: string;
  APP_LOGO_PATH?: string;
};

/** Environment over the built-in defaults, as the LMS does with no setting. */
export function brandingFromEnv(env: BrandingEnv): LandingBranding {
  const appName = pick(env.APP_NAME, LANDING_DEFAULT_BRANDING.appName);
  return {
    appName,
    shortName: pick(env.APP_SHORT_NAME, appName),
    tagline: pick(env.APP_TAGLINE, LANDING_DEFAULT_BRANDING.tagline),
    logoSrc: safeLogoSrc(pick(env.APP_LOGO_PATH)) ?? DEFAULT_LOGO_SRC,
  };
}

/** The LMS's manifest, each field falling back on its own. */
export function brandingFromManifest(json: unknown, fallback: LandingBranding): LandingBranding {
  if (!json || typeof json !== 'object') return fallback;
  const m = json as {name?: unknown; short_name?: unknown; description?: unknown; icons?: unknown};
  const appName = pick(m.name, fallback.appName);
  const firstIcon = Array.isArray(m.icons)
    ? (m.icons[0] as {src?: unknown} | undefined)
    : undefined;
  return {
    appName,
    shortName: pick(m.short_name, appName),
    tagline: pick(m.description, fallback.tagline),
    logoSrc: safeLogoSrc(pick(firstIcon?.src)) ?? fallback.logoSrc,
  };
}

/** Where to read the manifest from: the LMS on the internal network in Docker. */
function manifestUrl(): string | null {
  const explicit = process.env.LANDING_BRANDING_URL?.trim();
  if (explicit) return explicit;
  const origin = process.env.NEXT_PUBLIC_APP_ORIGIN?.trim();
  return origin ? `${origin.replace(/\/+$/, '')}/manifest.webmanifest` : null;
}

export async function getLandingBranding(): Promise<LandingBranding> {
  const fallback = brandingFromEnv({
    APP_NAME: process.env.APP_NAME,
    APP_SHORT_NAME: process.env.APP_SHORT_NAME,
    APP_TAGLINE: process.env.APP_TAGLINE,
    APP_LOGO_PATH: process.env.APP_LOGO_PATH,
  });
  const url = manifestUrl();
  if (!url) return fallback;
  try {
    const response = await fetch(url, {
      next: {revalidate: LANDING_REVALIDATE_SECONDS},
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return fallback;
    return brandingFromManifest(await response.json(), fallback);
  } catch {
    return fallback;
  }
}
