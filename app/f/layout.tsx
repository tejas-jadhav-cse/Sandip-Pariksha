import {AccessDenied} from '@/components/auth/AccessDenied';
import {WorkerBanner} from '@/components/admin/WorkerBanner';
import {RoleShell} from '@/components/shell/RoleShell';
import {getBranding} from '@/lib/branding';
import {Stack} from '@astryxdesign/core/Stack';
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
      appName={(await getBranding()).appName}
      role="faculty"
      user={{name: guard.user.name, loginId: guard.user.loginId}}
    >
      <Stack gap={4}>
        <WorkerBanner />
        {children}
      </Stack>
    </RoleShell>
  );
}
