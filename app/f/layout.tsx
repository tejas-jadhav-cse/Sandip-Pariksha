import {getTranslations} from 'next-intl/server';
import {AccessDenied} from '@/components/auth/AccessDenied';
import {WorkerBanner} from '@/components/admin/WorkerBanner';
import {appVersion} from '@/lib/version';
import {RoleShell, type NavBadges} from '@/components/shell/RoleShell';
import {ViewAsBanner} from '@/components/shell/ViewAsBanner';
import {DeviceProvider} from '@/components/useIsPhone';
import {displayCollegeName, getBranding} from '@/lib/branding';
import {guardArea} from '@/lib/auth/guard';
import {isPhoneRequest} from '@/lib/device';
import {facultyNavCounts} from '@/lib/faculty/nav-counts';

/**
 * Faculty area frame. The super admin may enter it too — spec §6 gives them
 * every faculty capability — but a student may not.
 *
 * The sidebar carries the counts a teacher acts on (spec §12.3): exams live
 * now, Q7/Q8 answers waiting for a mark, integrity flags not yet reviewed.
 * A count that fails to load leaves the menu without badges rather than
 * breaking every page.
 */
export default async function FacultyLayout({children}: {children: React.ReactNode}) {
  const guard = await guardArea('faculty', '/f');
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  const [branding, isPhone, counts, t, tCommon] = await Promise.all([
    getBranding(),
    isPhoneRequest(),
    facultyNavCounts().catch(() => null),
    getTranslations('nav'),
    getTranslations('common'),
  ]);

  const badges: NavBadges = {};
  if (counts) {
    if (counts.live > 0) badges['/f/live'] = {label: t('badgeLive', {count: counts.live}), variant: 'red'};
    else if (counts.lobby > 0)
      badges['/f/live'] = {label: t('badgeLobby', {count: counts.lobby}), variant: 'yellow'};
    if (counts.pendingChecks > 0)
      badges['/f/checking'] = {label: String(counts.pendingChecks), variant: 'neutral'};
    if (counts.unreviewedFlags > 0)
      badges['/f/flags'] = {label: String(counts.unreviewedFlags), variant: 'neutral'};
  }

  return (
    <DeviceProvider isPhone={isPhone}>
      <RoleShell
        version={appVersion()}
        appName={branding.appName}
        collegeName={displayCollegeName(branding, tCommon('collegeName'))}
        role="faculty"
        user={{name: guard.user.name, loginId: guard.user.loginId}}
        banner={
          <>
            <ViewAsBanner />
            <WorkerBanner audience="faculty" />
          </>
        }
        badges={badges}
      >
        {children}
      </RoleShell>
    </DeviceProvider>
  );
}
