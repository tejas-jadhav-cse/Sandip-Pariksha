import {can} from '@/lib/rbac';
import type {CurrentUser} from '@/lib/auth/current-user';
import {ReadinessScreen} from './ReadinessScreen';
import {evaluate} from '@/lib/readiness/evaluate';
import {gatherReadiness} from '@/lib/readiness/gather';

/** One page body for both roles (Phase 2 §G6): the facts, judged, rendered. */
export async function ReadinessPage({user, role}: {user: CurrentUser; role: 'superAdmin' | 'faculty'}) {
  const facts = await gatherReadiness();
  const {level, checks} = evaluate(facts);
  return (
    <ReadinessScreen
      role={role}
      level={level}
      checks={checks}
      facts={facts}
      loadTest={facts.loadTest}
      canImport={can(user, 'students.manage')}
    />
  );
}
