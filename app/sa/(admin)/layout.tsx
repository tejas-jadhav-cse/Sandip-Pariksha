import {getTranslations} from 'next-intl/server';
import {AccessDenied} from '@/components/auth/AccessDenied';
import {WorkerBanner} from '@/components/admin/WorkerBanner';
import {appVersion} from '@/lib/version';
import {RoleShell} from '@/components/shell/RoleShell';
import {ViewAsBanner} from '@/components/shell/ViewAsBanner';
import {DeviceProvider} from '@/components/useIsPhone';
import {displayCollegeName, getBranding} from '@/lib/branding';
import {guardArea} from '@/lib/auth/guard';
import {isPhoneRequest} from '@/lib/device';

/**
 * Super-admin area frame. `/sa/login` sits outside this group on purpose:
 * it is a standalone dark page that the rest of the app never links to.
 *
 * The worker banner is here too, in its technical form: the super admin is
 * the one person who can start the worker again.
 */
export default async function SuperAdminLayout({children}: {children: React.ReactNode}) {
  const guard = await guardArea('superAdmin', '/sa');
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  const [branding, isPhone, tCommon] = await Promise.all([
    getBranding(),
    isPhoneRequest(),
    getTranslations('common'),
  ]);

  return (
    <DeviceProvider isPhone={isPhone}>
      <RoleShell
        version={appVersion()}
        appName={branding.appName}
        collegeName={displayCollegeName(branding, tCommon('collegeName'))}
        role="superAdmin"
        user={{name: guard.user.name, loginId: guard.user.loginId}}
        // While viewing as someone this area is always "not allowed" (the
        // person is never a super admin) and AccessDenied carries the red
        // banner; here it shows only for a ticket that has stopped working.
        banner={
          <>
            <ViewAsBanner />
            <WorkerBanner audience="admin" />
          </>
        }
      >
        {children}
      </RoleShell>
    </DeviceProvider>
  );
}
