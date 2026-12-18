import {AccessDenied} from '@/components/auth/AccessDenied';
import {appVersion} from '@/lib/version';
import {RoleShell} from '@/components/shell/RoleShell';
import {getBranding} from '@/lib/branding';
import {guardArea} from '@/lib/auth/guard';

/**
 * Super-admin area frame. `/sa/login` sits outside this group on purpose:
 * it is a standalone dark page that the rest of the app never links to.
 */
export default async function SuperAdminLayout({children}: {children: React.ReactNode}) {
  const guard = await guardArea('superAdmin', '/sa');
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  return (
    <RoleShell
      version={appVersion()}
      appName={(await getBranding()).appName}
      role="superAdmin"
      user={{name: guard.user.name, loginId: guard.user.loginId}}
    >
      {children}
    </RoleShell>
  );
}
