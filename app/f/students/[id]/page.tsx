import {Placeholder} from '@/components/Placeholder';
import {requireAction} from '@/lib/auth/current-user';

/**
 * Student analytics profile (spec §14.2) — built in M10. The route exists from
 * M3 because the students table links every name here.
 */
export default async function StudentProfilePage() {
  await requireAction('analytics.viewAll');
  return <Placeholder title="Student analytics" milestone="M10" />;
}
