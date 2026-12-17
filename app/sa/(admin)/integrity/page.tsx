import {requireAction} from '@/lib/auth/current-user';
import {getSetting} from '@/lib/settings';
import {IntegrityDefaultsScreen} from '@/components/admin/IntegrityDefaultsScreen';
import {saveIntegrityDefaultsAction} from './actions';

/** Anti-cheating defaults for new live exams (spec §12.4). */
export const dynamic = 'force-dynamic';

export default async function IntegrityDefaultsPage() {
  await requireAction('settings.manage');
  const view = await getSetting('liveExam.defaultRules');
  return <IntegrityDefaultsScreen view={{...view}} save={saveIntegrityDefaultsAction} />;
}
