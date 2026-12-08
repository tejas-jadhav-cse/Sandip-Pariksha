'use server';

import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {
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

export interface FacultyActionState {
  ok: boolean;
  message?: string;
  slipToken?: string;
  count?: number;
}

const newFaculty = z.object({
  facultyId: z.string().trim().min(1, 'Give the faculty member a login ID'),
  name: z.string().trim().min(1, 'Name is required'),
  email: z.string().trim().optional(),
  mobile: z.string().trim().optional(),
});

function fail(message: string): FacultyActionState {
  return {ok: false, message};
}

export async function createFacultyAction(
  _previous: FacultyActionState,
  formData: FormData,
): Promise<FacultyActionState> {
  const me = await requireAction('faculty.manage');

  const parsed = newFaculty.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Check the details');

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
    return fail(error instanceof Error ? error.message : 'That account could not be created');
  }
}

export async function updateFacultyAction(
  _previous: FacultyActionState,
  formData: FormData,
): Promise<FacultyActionState> {
  const me = await requireAction('faculty.manage');

  const userId = String(formData.get('userId') ?? '');
  if (!userId) return fail('That faculty member does not exist');

  try {
    await updateFaculty(me.id, userId, {
      name: String(formData.get('name') ?? '').trim() || undefined,
      email: String(formData.get('email') ?? '').trim() || null,
      mobile: String(formData.get('mobile') ?? '').trim() || null,
    });
    revalidatePath('/sa/faculty');
    return {ok: true};
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That change could not be saved');
  }
}

export async function resetFacultyPasswordAction(
  _previous: FacultyActionState,
  formData: FormData,
): Promise<FacultyActionState> {
  const me = await requireAction('faculty.manage');

  const userIds = formData.getAll('userId').map(String).filter(Boolean);
  if (userIds.length === 0) return fail('Choose a faculty member');

  const issued = await resetFacultyPasswords(me.id, userIds);
  if (issued.length === 0) return fail('None of those accounts could be found');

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
  if (!userId) return fail('That faculty member does not exist');
  if (userId === me.id) return fail('You cannot block your own account');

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
  if (!userId) return fail('That faculty member does not exist');

  await unlockFaculty(me.id, userId);
  revalidatePath('/sa/faculty');
  return {ok: true};
}
