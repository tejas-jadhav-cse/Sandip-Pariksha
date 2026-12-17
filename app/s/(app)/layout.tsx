import {AccessDenied} from '@/components/auth/AccessDenied';
import {RoleShell} from '@/components/shell/RoleShell';
import {getBranding} from '@/lib/branding';
import {guardArea} from '@/lib/auth/guard';

/**
 * Student area frame. The board-style exam screen lives in the sibling
 * `(exam)` group and deliberately gets no sidebar (spec §10).
 */
export default async function StudentLayout({children}: {children: React.ReactNode}) {
  const guard = await guardArea('student', '/s');
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  return (
    <RoleShell
      appName={(await getBranding()).appName}
      role="student"
      user={{name: guard.user.name, loginId: guard.user.loginId}}
    >
      {children}
    </RoleShell>
  );
}
