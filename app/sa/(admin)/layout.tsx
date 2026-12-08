import {RoleShell} from '@/components/shell/RoleShell';

/**
 * Super-admin area frame. `/sa/login` sits outside this group on purpose:
 * it is a standalone dark page that the rest of the app never links to.
 */
export default function SuperAdminLayout({children}: {children: React.ReactNode}) {
  return <RoleShell role="superAdmin">{children}</RoleShell>;
}
