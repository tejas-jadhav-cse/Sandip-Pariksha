import {requireAction} from '@/lib/auth/current-user';
import {getSetting} from '@/lib/settings';
import {SettingsScreen, type SettingsView} from '@/components/admin/SettingsScreen';
import {saveSettingsAction} from './actions';

/** Settings and branding (spec §12.4). */
export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage() {
  await requireAction('settings.manage');

  const [
    collegeName,
    appName,
    shortName,
    tagline,
    logoPath,
    examDate,
    defaultLanguage,
    showRank,
    forcePasswordChange,
    sessionTimeoutHours,
    loginAttempts,
    loginLockMinutes,
    weightConcepts,
    weightMocks,
    weightSyllabus,
  ] = await Promise.all([
    getSetting('branding.collegeName'),
    getSetting('branding.appName'),
    getSetting('branding.shortName'),
    getSetting('branding.tagline'),
    getSetting('branding.logoPath'),
    getSetting('board.examDate'),
    getSetting('i18n.defaultLanguage'),
    getSetting('analytics.showRank'),
    getSetting('security.forcePasswordChangeOnFirstLogin'),
    getSetting('security.sessionTimeoutHours'),
    getSetting('security.loginAttemptsBeforeLock'),
    getSetting('security.loginLockMinutes'),
    getSetting('readiness.weightConcepts'),
    getSetting('readiness.weightMocks'),
    getSetting('readiness.weightSyllabus'),
  ]);

  const view: SettingsView = {
    collegeName,
    appName,
    shortName,
    tagline,
    logoPath,
    examDate,
    defaultLanguage,
    showRank,
    forcePasswordChange,
    sessionTimeoutHours,
    loginAttempts,
    loginLockMinutes,
    weightConcepts,
    weightMocks,
    weightSyllabus,
  };

  return <SettingsScreen view={view} save={saveSettingsAction} />;
}
