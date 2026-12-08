import {prisma} from './prisma';

/**
 * Global settings (`Setting` rows), with the spec's defaults as the fallback.
 *
 * The seed writes every key, but reading must never depend on that: a fresh
 * database, a key the super admin deleted, or a value of the wrong shape all
 * fall back to the documented default rather than throwing mid-exam.
 *
 * Values are cached per process for a short window. The super admin's own
 * edits call `invalidateSettings()` (M10's settings screens), and nothing here
 * changes often enough for a stale read to matter for a minute.
 */
export const SETTING_DEFAULTS = {
  'security.loginAttemptsBeforeLock': 5,
  'security.loginLockMinutes': 15,
  'security.sessionTimeoutHours': 12,
  'security.forcePasswordChangeOnFirstLogin': false,
  'i18n.defaultLanguage': 'en',
} as const;

type SettingKey = keyof typeof SETTING_DEFAULTS;

const CACHE_TTL_MS = 60_000;

const cache = new Map<string, {value: unknown; at: number}>();

export function invalidateSettings(key?: string): void {
  if (key) cache.delete(key);
  else cache.clear();
}

/**
 * Reads one setting. The default's type decides what counts as valid, so a
 * malformed row cannot turn a number into a string halfway through a login.
 */
export async function getSetting<K extends SettingKey>(
  key: K,
): Promise<(typeof SETTING_DEFAULTS)[K]> {
  const fallback = SETTING_DEFAULTS[key];

  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.value as (typeof SETTING_DEFAULTS)[K];
  }

  let value: unknown = fallback;
  try {
    const row = await prisma.setting.findUnique({where: {key}});
    if (row && typeof row.value === typeof fallback && row.value !== null) {
      value = row.value;
    }
  } catch {
    // Database unreachable: the default is a safe answer for every key here.
    value = fallback;
  }

  cache.set(key, {value, at: Date.now()});
  return value as (typeof SETTING_DEFAULTS)[K];
}
