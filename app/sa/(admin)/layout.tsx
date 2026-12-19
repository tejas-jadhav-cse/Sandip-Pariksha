import {AccessDenied} from '@/components/auth/AccessDenied';
import {WorkerBanner} from '@/components/admin/WorkerBanner';
import {appVersion} from '@/lib/version';
import {RoleShell} from '@/components/shell/RoleShell';
import {DeviceProvider} from '@/components/useIsPhone';
import {getBranding} from '@/lib/branding';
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

  const [branding, isPhone] = await Promise.all([getBranding(), isPhoneRequest()]);

  return (
    <DeviceProvider isPhone={isPhone}>
      <RoleShell
        version={appVersion()}
        appName={branding.appName}
        role="superAdmin"
        user={{name: guard.user.name, loginId: guard.user.loginId}}
        banner={<WorkerBanner audience="admin" />}
      >
        {children}
      </RoleShell>
    </DeviceProvider>
  );
}
