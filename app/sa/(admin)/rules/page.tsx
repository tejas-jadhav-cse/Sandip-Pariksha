import {requireAction} from '@/lib/auth/current-user';
import {getSetting} from '@/lib/settings';
import {RulesScreen} from '@/components/admin/RulesScreen';
import {saveRulesAction} from './actions';

/** Answer-checking rules (spec §12.4). */
export const dynamic = 'force-dynamic';

export default async function RulesPage() {
  await requireAction('settings.manage');

  const [mcqWrongOptionZeroes, mcqPartialCredit, q7Counted, ignoreTrailingPunctuation] =
    await Promise.all([
      getSetting('scoring.mcqWrongOptionZeroes'),
      getSetting('scoring.mcqPartialCredit'),
      getSetting('scoring.q7Counted'),
      getSetting('normalisation.ignoreTrailingPunctuation'),
    ]);

  return (
    <RulesScreen
      view={{mcqWrongOptionZeroes, mcqPartialCredit, q7Counted, ignoreTrailingPunctuation}}
      save={saveRulesAction}
    />
  );
}
