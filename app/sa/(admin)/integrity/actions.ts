'use server';

import {revalidatePath} from 'next/cache';
import {audit} from '@/lib/audit';
import {requireAction} from '@/lib/auth/current-user';
import {prisma} from '@/lib/prisma';
import {type LiveRuleDefaults, getSetting, invalidateSettings} from '@/lib/settings';

const KEY = 'liveExam.defaultRules';

/**
 * Default live-exam rules (spec §12.4 `/sa/integrity`). Only the starting
 * values of the create form: an exam already scheduled keeps its own rules.
 */
export async function saveIntegrityDefaultsAction(
  values: LiveRuleDefaults,
): Promise<{ok: boolean}> {
  const user = await requireAction('settings.manage');

  const limit = Math.floor(Number(values.warningLimit));
  const next: LiveRuleDefaults = {
    warningLimit: Number.isFinite(limit) ? Math.min(10, Math.max(1, limit)) : 3,
    autoSubmitOnLimit: values.autoSubmitOnLimit === true,
    shuffle: values.shuffle === true,
    releaseAnswers: values.releaseAnswers === true,
    releaseQ7Q8: values.releaseQ7Q8 === true,
  };

  const before = await getSetting(KEY);
  await prisma.setting.upsert({
    where: {key: KEY},
    create: {key: KEY, value: {...next}},
    update: {value: {...next}},
  });
  invalidateSettings(KEY);

  await audit({
    actorId: user.id,
    action: 'integrityDefaults.save',
    entity: 'Setting',
    entityId: KEY,
    before: {...before},
    after: {...next},
  });

  revalidatePath('/sa/integrity');
  return {ok: true};
}
