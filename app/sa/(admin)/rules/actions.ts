'use server';

import {revalidatePath} from 'next/cache';
import {audit} from '@/lib/audit';
import {requireAction} from '@/lib/auth/current-user';
import {prisma} from '@/lib/prisma';
import {invalidateSettings} from '@/lib/settings';
import type {RulesView} from '@/components/admin/RulesScreen';

/**
 * Answer-checking rules (spec §9, §12.4 `/sa/rules`). These four rows are
 * read by every submit (lib/scoring.ts), so the values are rebuilt here from
 * booleans and a fixed choice rather than stored as the form sent them.
 */
export async function saveRulesAction(values: RulesView): Promise<{ok: boolean}> {
  const user = await requireAction('settings.manage');

  const next: Record<string, boolean | string> = {
    'scoring.mcqWrongOptionZeroes': values.mcqWrongOptionZeroes === true,
    'scoring.mcqPartialCredit': values.mcqPartialCredit === true,
    'scoring.q7Counted': values.q7Counted === 'BEST' ? 'BEST' : 'FIRST_ATTEMPTED',
    'normalisation.ignoreTrailingPunctuation': values.ignoreTrailingPunctuation === true,
  };

  const before = await prisma.setting.findMany({where: {key: {in: Object.keys(next)}}});
  for (const [key, value] of Object.entries(next)) {
    await prisma.setting.upsert({where: {key}, create: {key, value}, update: {value}});
    invalidateSettings(key);
  }

  await audit({
    actorId: user.id,
    action: 'rules.save',
    entity: 'Setting',
    before: Object.fromEntries(before.map((row) => [row.key, row.value])) as never,
    after: next as never,
  });

  revalidatePath('/sa/rules');
  return {ok: true};
}
