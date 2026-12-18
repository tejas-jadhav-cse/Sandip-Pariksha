import {requireAction} from '@/lib/auth/current-user';
import {ReadinessPage} from '@/components/readiness/ReadinessPage';

/** Launch readiness, the super admin's view (Phase 2 §G6, D-139). */
export const dynamic = 'force-dynamic';

export default async function SuperAdminReadinessPage() {
  const user = await requireAction('settings.manage');
  return <ReadinessPage user={user} role="superAdmin" />;
}
