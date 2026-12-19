import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {ProfileScreen} from '@/components/shell/ProfileScreen';
import {requireUser} from '@/lib/auth/current-user';
import {displayCollegeName, getBranding} from '@/lib/branding';
import {courseTone} from '@/lib/ui/status-tone';
import {appVersion} from '@/lib/version';

export async function generateMetadata(): Promise<Metadata> {
  return {title: (await getTranslations('profilePage'))('title')};
}

/**
 * The phone's Profile tab (owner, 19 Dec 2026): who is signed in, the pages
 * that are not tabs (My progress, Live exam), and the account — password,
 * language, help, About and Sign out. The same things are in the desktop
 * sidebar, so on a desktop this page is simply a tidy duplicate.
 */
export default async function ProfilePage() {
  const user = await requireUser('/s/profile');
  const [t, tCommon, branding] = await Promise.all([
    getTranslations('home'),
    getTranslations('common'),
    getBranding(),
  ]);
  const student = user.student;
  const course = student
    ? t.has(`stream.${student.streamCode}`)
      ? t(`stream.${student.streamCode}`)
      : student.streamName
    : null;

  return (
    <ProfileScreen
      name={user.name}
      loginId={user.loginId}
      classLine={
        student ? t('classShort', {standard: student.standardNumber, division: student.division}) : null
      }
      course={course && student ? {label: course, tone: courseTone(student.streamCode)} : null}
      appName={branding.appName}
      collegeName={displayCollegeName(branding, tCommon('collegeName'))}
      version={appVersion()}
    />
  );
}
