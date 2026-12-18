import {AccessDenied} from '@/components/auth/AccessDenied';
import {WorkerBanner} from '@/components/admin/WorkerBanner';
import {appVersion} from '@/lib/version';
import {RoleShell} from '@/components/shell/RoleShell';
import {getBranding} from '@/lib/branding';
import {guardArea} from '@/lib/auth/guard';

/**
 * Faculty area frame. The super admin may enter it too — spec §6 gives them
 * every faculty capability — but a student may not.
 */
export default async function FacultyLayout({children}: {children: React.ReactNode}) {
  const guard = await guardArea('faculty', '/f');
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  return (
    <RoleShell
      version={appVersion()}
      appName={(await getBranding()).appName}
      role="faculty"
      user={{name: guard.user.name, loginId: guard.user.loginId}}
      banner={<WorkerBanner />}
    >
      {children}
    </RoleShell>
  );
}
