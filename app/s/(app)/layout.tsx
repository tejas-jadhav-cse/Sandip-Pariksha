import {RoleShell} from '@/components/shell/RoleShell';

/**
 * Student area frame. The board-style exam screen lives in the sibling
 * `(exam)` group and deliberately gets no sidebar (spec §10).
 */
export default function StudentLayout({children}: {children: React.ReactNode}) {
  return <RoleShell role="student">{children}</RoleShell>;
}
