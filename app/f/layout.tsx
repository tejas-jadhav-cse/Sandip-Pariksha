import {RoleShell} from '@/components/shell/RoleShell';

export default function FacultyLayout({children}: {children: React.ReactNode}) {
  return <RoleShell role="faculty">{children}</RoleShell>;
}
