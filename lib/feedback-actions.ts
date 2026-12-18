'use server';

import {revalidatePath} from 'next/cache';
import {audit} from './audit';
import {getCurrentUser, requireAction} from './auth/current-user';
import {feedbackAudience, feedbackInput, saveFeedback} from './feedback';
import {prisma} from './prisma';
import {invalidateSettings} from './settings';

/**
 * Pilot feedback's writes (Phase 2 §G7, D-140). Sending checks the same rule
 * that shows the button, so a student outside the pilot cannot post one by
 * hand; the switches and the delete are the super admin's.
 */

export async function sendFeedbackAction(input: {
  rating: number;
  confusing: string;
  improve: string;
  page?: string;
}): Promise<{ok: boolean}> {
  const user = await getCurrentUser();
  if (!(await feedbackAudience(user)) || !user) return {ok: false};
  const parsed = feedbackInput.safeParse(input);
  if (!parsed.success) return {ok: false};
  await saveFeedback(user, parsed.data);
  return {ok: true};
}

async function saveSwitch(key: 'pilotFeedback' | 'pilotFeedback.faculty', on: boolean, actorId: string) {
  await prisma.setting.upsert({where: {key}, create: {key, value: on}, update: {value: on}});
  invalidateSettings(key);
  await audit({actorId, action: 'pilotFeedback.setting', entity: 'Setting', entityId: key, after: {on}});
}

export async function setPilotFeedbackAction(on: boolean): Promise<{ok: boolean}> {
  const user = await requireAction('settings.manage');
  await saveSwitch('pilotFeedback', on === true, user.id);
  revalidatePath('/sa/feedback');
  return {ok: true};
}

export async function setFacultyFeedbackAction(on: boolean): Promise<{ok: boolean}> {
  const user = await requireAction('settings.manage');
  await saveSwitch('pilotFeedback.faculty', on === true, user.id);
  revalidatePath('/sa/feedback');
  return {ok: true};
}

export async function setPilotBatchAction(batchId: string, on: boolean): Promise<{ok: boolean}> {
  const user = await requireAction('settings.manage');
  const batch = await prisma.batch.update({
    where: {id: String(batchId)},
    data: {pilotFeedback: on === true},
    select: {id: true, name: true},
  });
  await audit({actorId: user.id, action: 'pilotFeedback.batch', entity: 'Batch', entityId: batch.id, after: {name: batch.name, pilot: on === true}});
  revalidatePath('/sa/feedback');
  return {ok: true};
}

export async function deleteAllFeedbackAction(): Promise<{ok: boolean; count: number}> {
  const user = await requireAction('settings.manage');
  const {count} = await prisma.feedback.deleteMany({});
  await audit({actorId: user.id, action: 'pilotFeedback.deleted', entity: 'Feedback', after: {count}});
  revalidatePath('/sa/feedback');
  return {ok: true, count};
}
