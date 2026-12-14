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
  /**
   * Sign-in attempts a minute from one address (spec §16).
   *
   * Set high on purpose. A computer lab reaches a hosted server through one
   * public address, so a whole class signing in before a live exam looks like
   * a single very busy client. This limit is only there to blunt a scripted
   * flood; the per-account limit above is what actually protects an account.
   */
  'security.loginAttemptsPerMinutePerIp': 600,
  /**
   * Ranges exempt from the per-address limit — the college's own networks.
   * Empty by default: trust has to be granted deliberately. See SECURITY.md.
   */
  'security.trustedNetworks': [] as readonly string[],
  'security.sessionTimeoutHours': 12,
  /** Printed on login slips and credential lists (spec §13.6). */
  'branding.collegeName': 'Sandip University JC',
  'branding.appName': 'IT Practice',
  'security.forcePasswordChangeOnFirstLogin': false,
  'i18n.defaultLanguage': 'en',

  /**
   * Marking rules (spec §9.2). The defaults are the board's, read off the
   * marking scheme; they are settings because §20 still lists "confirm Q4/Q5
   * partial marking and the Q7 >5-attempted rule" as open with the board, and
   * the answer must not need a release.
   */
  'scoring.mcqWrongOptionZeroes': true,
  'scoring.mcqPartialCredit': true,
  /** Which five of eight Q7 answers count. */
  'scoring.q7Counted': 'FIRST_ATTEMPTED' as 'FIRST_ATTEMPTED' | 'BEST',
  /** Strip a trailing full stop from a Q1 answer; never from `.jpg`. */
  'normalisation.ignoreTrailingPunctuation': true,

  /**
   * The readiness score's three weights (spec §9.4). They are settings
   * because the formula is a judgement, not a board rule: a college that
   * cares more about mock scores than coverage can say so without a release.
   * They do not have to add up to one, and nothing here assumes they do.
   */
  'readiness.weightConcepts': 0.6,
  'readiness.weightMocks': 0.3,
  'readiness.weightSyllabus': 0.1,

  /**
   * The HSC IT exam date, shown on the student's home as a countdown
   * (spec §20 [EXAM DATE]). Empty until the board announces it; the line is
   * left out rather than guessed.
   */
  'board.examDate': '',

  /**
   * How long raw records are kept (v2 §7). Anti-cheating events older than
   * this are pruned by the worker, the attempt keeping its counts; audit rows
   * the same. The audit period is spec §16's "at least 2 academic years".
   */
  'retention.integrityMonths': 12,
  'retention.auditMonths': 24,
  /** Show a student their rank in the batch (spec §12.4). */
  'analytics.showRank': false,
  'branding.logoKey': '',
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
    if (row && matchesShape(row.value, fallback)) {
      value = row.value;
    }
  } catch {
    // Database unreachable: the default is a safe answer for every key here.
    value = fallback;
  }

  cache.set(key, {value, at: Date.now()});
  return value as (typeof SETTING_DEFAULTS)[K];
}

/**
 * Is a stored value the same shape as the default?
 *
 * `typeof` alone cannot tell a list from an object, and a trusted-networks row
 * that turned into `{}` must fall back to "trust nothing" rather than reach
 * `inAnyNetwork` as a surprise.
 */
function matchesShape(value: unknown, fallback: unknown): boolean {
  if (Array.isArray(fallback)) {
    return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
  }
  return value !== null && typeof value === typeof fallback;
}
