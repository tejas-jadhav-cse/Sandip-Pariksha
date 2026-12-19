import {getTranslations} from 'next-intl/server';
import {AccessDenied} from '@/components/auth/AccessDenied';
import {appVersion} from '@/lib/version';
import {RoleShell} from '@/components/shell/RoleShell';
import {ViewAsBanner} from '@/components/shell/ViewAsBanner';
import {DeviceProvider} from '@/components/useIsPhone';
import {displayCollegeName, getBranding} from '@/lib/branding';
import {guardArea} from '@/lib/auth/guard';
import {isPhoneRequest} from '@/lib/device';
import {courseTone} from '@/lib/ui/status-tone';

/**
 * Student area frame. The board-style exam screen lives in the sibling
 * `(exam)` group and deliberately gets no sidebar (spec §10).
 *
 * The sidebar's footer card says who is signed in with their class and course
 * badge (spec §12.2): Science in the info tone, Commerce in purple (§5.4).
 */
export default async function StudentLayout({children}: {children: React.ReactNode}) {
  const guard = await guardArea('student', '/s');
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  const [branding, isPhone, t, tCommon] = await Promise.all([
    getBranding(),
    isPhoneRequest(),
    getTranslations('home'),
    getTranslations('common'),
  ]);
  const student = guard.user.student;
  const courseName = student
    ? t.has(`stream.${student.streamCode}`)
      ? t(`stream.${student.streamCode}`)
      : student.streamName
    : null;

  return (
    <DeviceProvider isPhone={isPhone}>
      <RoleShell
        version={appVersion()}
        appName={branding.appName}
        collegeName={displayCollegeName(branding, tCommon('collegeName'))}
        role="student"
        banner={<ViewAsBanner />}
        user={{
          name: guard.user.name,
          loginId: guard.user.loginId,
          classLine: student
            ? t('classShort', {standard: student.standardNumber, division: student.division})
            : undefined,
          course:
            student && courseName
              ? {
                  label: courseName,
                  variant: courseTone(student.streamCode),
                }
              : undefined,
        }}
      >
        {children}
      </RoleShell>
    </DeviceProvider>
  );
}
