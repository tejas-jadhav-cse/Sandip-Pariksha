import {requireAction} from '@/lib/auth/current-user';
import {ReadinessPage} from '@/components/readiness/ReadinessPage';

/**
 * Launch readiness for faculty (Phase 2 §G6, D-139): the same checks,
 * read-only, with links to the screens a teacher can fix them on. One school
 * today, so "their subjects" is every subject; Phase 3 scopes it.
 */
export const dynamic = 'force-dynamic';

export default async function FacultyReadinessPage() {
  const user = await requireAction('analytics.viewAll');
  return <ReadinessPage user={user} role={user.role === 'SUPER_ADMIN' ? 'superAdmin' : 'faculty'} />;
}
