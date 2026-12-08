import {AccessDenied} from '@/components/auth/AccessDenied';
import {RoleShell} from '@/components/shell/RoleShell';
import {guardArea} from '@/lib/auth/guard';

/**
 * Faculty area frame. The super admin may enter it too — spec §6 gives them
 * every faculty capability — but a student may not.
 */
export default async function FacultyLayout({children}: {children: React.ReactNode}) {
  const guard = await guardArea('faculty', '/f');
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  return (
    <RoleShell role="faculty" user={{name: guard.user.name, loginId: guard.user.loginId}}>
      {children}
    </RoleShell>
  );
}
