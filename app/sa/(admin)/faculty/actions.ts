'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {
  FacultyIdInUseError,
  createFaculty,
  resetFacultyPasswords,
  setFacultyBlocked,
  unlockFaculty,
  updateFaculty,
} from '@/lib/faculty/service';
import {storeSlipBatch} from '@/lib/students/slip-batch';

/**
 * Faculty accounts (spec §12.4) — super admin only, and the capability check
 * says so rather than the route: `faculty.manage` belongs to one role.
 */

/** A key under `facultyAccounts.error` in the message catalogues. */
export type FacultyErrorKey =
  | 'idRequired'
  | 'nameRequired'
  | 'idInUse'
  | 'notFound'
  | 'chooseOne'
  | 'selfBlock'
  | 'failed';

export interface FacultyActionState {
  ok: boolean;
  messageKey?: FacultyErrorKey;
  values?: Record<string, string>;
  slipToken?: string;
  count?: number;
}

const newFaculty = z.object({
  facultyId: z.string().trim().min(1, 'idRequired'),
  name: z.string().trim().min(1, 'nameRequired'),
  email: z.string().trim().optional(),
  mobile: z.string().trim().optional(),
});

function fail(messageKey: FacultyErrorKey, values?: Record<string, string>): FacultyActionState {
  return {ok: false, messageKey, values};
}

export async function createFacultyAction(
  _previous: FacultyActionState,
  formData: FormData,
): Promise<FacultyActionState> {
  const me = await requireAction('faculty.manage');

  const parsed = newFaculty.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const key = parsed.error.issues[0]?.message;
    return fail(key === 'idRequired' || key === 'nameRequired' ? key : 'failed');
  }

  try {
    const issued = await createFaculty(me.id, parsed.data);
    const slipToken = await storeSlipBatch({
      issuedById: me.id,
      heading: issued.fullName,
      issuedAt: new Date().toISOString(),
      students: [{...issued, division: '—'}],
    });
    revalidatePath('/sa/faculty');
    return {ok: true, count: 1, slipToken};
  } catch (error) {
    if (error instanceof FacultyIdInUseError) return fail('idInUse', {id: error.facultyId});
    return fail('failed');
  }
}

export async function updateFacultyAction(
  _previous: FacultyActionState,
  formData: FormData,
): Promise<FacultyActionState> {
  const me = await requireAction('faculty.manage');

  const userId = String(formData.get('userId') ?? '');
  if (!userId) return fail('notFound');

  try {
    await updateFaculty(me.id, userId, {
      name: String(formData.get('name') ?? '').trim() || undefined,
      email: String(formData.get('email') ?? '').trim() || null,
      mobile: String(formData.get('mobile') ?? '').trim() || null,
    });
    revalidatePath('/sa/faculty');
    return {ok: true};
  } catch (error) {
    return fail(error instanceof Error && /does not exist/.test(error.message) ? 'notFound' : 'failed');
  }
}

export async function resetFacultyPasswordAction(
  _previous: FacultyActionState,
  formData: FormData,
): Promise<FacultyActionState> {
  const me = await requireAction('faculty.manage');

  const userIds = formData.getAll('userId').map(String).filter(Boolean);
  if (userIds.length === 0) return fail('chooseOne');

  const issued = await resetFacultyPasswords(me.id, userIds);
  if (issued.length === 0) return fail('notFound');

  const slipToken = await storeSlipBatch({
    issuedById: me.id,
    heading: 'Faculty passwords',
    issuedAt: new Date().toISOString(),
    students: issued.map((person) => ({...person, division: '—'})),
  });

  revalidatePath('/sa/faculty');
  return {ok: true, count: issued.length, slipToken};
}

export async function setFacultyBlockedAction(
  _previous: FacultyActionState,
  formData: FormData,
): Promise<FacultyActionState> {
  const me = await requireAction('faculty.manage');

  const userId = String(formData.get('userId') ?? '');
  if (!userId) return fail('notFound');
  if (userId === me.id) return fail('selfBlock');

  await setFacultyBlocked(me.id, userId, formData.get('blocked') === 'true');
  revalidatePath('/sa/faculty');
  return {ok: true};
}

export async function unlockFacultyAction(
  _previous: FacultyActionState,
  formData: FormData,
): Promise<FacultyActionState> {
  const me = await requireAction('faculty.manage');

  const userId = String(formData.get('userId') ?? '');
  if (!userId) return fail('notFound');

  await unlockFaculty(me.id, userId);
  revalidatePath('/sa/faculty');
  return {ok: true};
}
