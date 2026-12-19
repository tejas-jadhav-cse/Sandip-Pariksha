'use server';

import {revalidatePath} from 'next/cache';
import {audit} from '@/lib/audit';
import {requireAction} from '@/lib/auth/current-user';
import {prisma} from '@/lib/prisma';
import {invalidateSettings} from '@/lib/settings';
import {safeLogoPath} from '@/lib/branding';
import type {SettingsView} from '@/components/admin/SettingsScreen';

/**
 * Saving the global settings (spec §12.4).
 *
 * Every value is checked here rather than trusted from the form: these rows
 * feed the login lockout and the readiness score, and a session timeout of
 * zero or a negative lock would be a security change made by a typo.
 */

const KEYS = {
  collegeName: 'branding.collegeName',
  appName: 'branding.appName',
  shortName: 'branding.shortName',
  tagline: 'branding.tagline',
  logoPath: 'branding.logoPath',
  examDate: 'board.examDate',
  defaultLanguage: 'i18n.defaultLanguage',
  showRank: 'analytics.showRank',
  forcePasswordChange: 'security.forcePasswordChangeOnFirstLogin',
  sessionTimeoutHours: 'security.sessionTimeoutHours',
  loginAttempts: 'security.loginAttemptsBeforeLock',
  loginLockMinutes: 'security.loginLockMinutes',
  weightConcepts: 'readiness.weightConcepts',
  weightMocks: 'readiness.weightMocks',
  weightSyllabus: 'readiness.weightSyllabus',
} as const;

/** A key under `adminSettings.error` in the message catalogues. */
type SettingsErrorKey = 'collegeNameEmpty' | 'logoPath' | 'examDate' | 'weightsZero';

export async function saveSettingsAction(
  values: SettingsView,
): Promise<{ok: boolean; messageKey?: SettingsErrorKey}> {
  const user = await requireAction('settings.manage');

  const collegeName = values.collegeName.trim();
  if (!collegeName) return {ok: false, messageKey: 'collegeNameEmpty'};

  // The product names may be left empty: empty means "use the environment
  // value" (lib/branding.ts), which is how a deployment sets its own name.
  const appName = values.appName.trim().slice(0, 60);
  const shortName = values.shortName.trim().slice(0, 24);
  const tagline = values.tagline.trim().slice(0, 140);
  const logoPath = values.logoPath.trim();
  if (logoPath && !safeLogoPath(logoPath)) {
    return {ok: false, messageKey: 'logoPath'};
  }

  const examDate = values.examDate.trim();
  if (examDate && Number.isNaN(new Date(examDate).getTime())) {
    return {ok: false, messageKey: 'examDate'};
  }

  const language = values.defaultLanguage === 'mr' ? 'mr' : 'en';

  // Clamped rather than refused: a super admin typing 0 means "as short as
  // it goes", not "sign everybody out mid-exam".
  const sessionTimeoutHours = clamp(values.sessionTimeoutHours, 1, 24 * 30);
  const loginAttempts = clamp(values.loginAttempts, 3, 50);
  const loginLockMinutes = clamp(values.loginLockMinutes, 1, 24 * 60);

  const weights = {
    weightConcepts: clamp(values.weightConcepts, 0, 1),
    weightMocks: clamp(values.weightMocks, 0, 1),
    weightSyllabus: clamp(values.weightSyllabus, 0, 1),
  };
  if (weights.weightConcepts + weights.weightMocks + weights.weightSyllabus === 0) {
    return {ok: false, messageKey: 'weightsZero'};
  }

  const next: Record<string, unknown> = {
    [KEYS.collegeName]: collegeName,
    [KEYS.appName]: appName,
    [KEYS.shortName]: shortName,
    [KEYS.tagline]: tagline,
    [KEYS.logoPath]: logoPath,
    [KEYS.examDate]: examDate,
    [KEYS.defaultLanguage]: language,
    [KEYS.showRank]: values.showRank,
    [KEYS.forcePasswordChange]: values.forcePasswordChange,
    [KEYS.sessionTimeoutHours]: sessionTimeoutHours,
    [KEYS.loginAttempts]: loginAttempts,
    [KEYS.loginLockMinutes]: loginLockMinutes,
    [KEYS.weightConcepts]: weights.weightConcepts,
    [KEYS.weightMocks]: weights.weightMocks,
    [KEYS.weightSyllabus]: weights.weightSyllabus,
  };

  const before = await prisma.setting.findMany({where: {key: {in: Object.keys(next)}}});

  for (const [key, value] of Object.entries(next)) {
    await prisma.setting.upsert({
      where: {key},
      create: {key, value: value as never},
      update: {value: value as never},
    });
    invalidateSettings(key);
  }

  await audit({
    actorId: user.id,
    action: 'settings.save',
    entity: 'Setting',
    before: Object.fromEntries(before.map((row) => [row.key, row.value])) as never,
    after: next as never,
  });

  // The name is in every layout's title and sidebar.
  revalidatePath('/', 'layout');
  return {ok: true};
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}
