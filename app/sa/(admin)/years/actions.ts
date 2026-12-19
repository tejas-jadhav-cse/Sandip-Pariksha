'use server';

import {revalidatePath} from 'next/cache';
import {audit} from '@/lib/audit';
import {requireAction} from '@/lib/auth/current-user';
import {prisma} from '@/lib/prisma';
import {isYearLabel} from '@/lib/academic-year';

/**
 * Academic years (spec §12.4 `/sa/years`). Create and close only; promoting
 * a class from 11th to 12th is Phase 2 (spec §3.2).
 *
 * Closing a year changes nothing about its students: it marks which year is
 * current, which is what the faculty dashboard and the import read.
 */

/** `messageKey` is under `adminYears.error` in the message catalogues. */
export type YearActionResult =
  | {ok: true}
  | {ok: false; messageKey: 'format' | 'exists' | 'gone'; values?: {label: string}};

export async function createYearAction(label: string): Promise<YearActionResult> {
  const user = await requireAction('academicYear.manage');
  const clean = label.trim();
  if (!isYearLabel(clean)) {
    return {ok: false, messageKey: 'format'};
  }
  if (await prisma.academicYear.findUnique({where: {label: clean}})) {
    return {ok: false, messageKey: 'exists', values: {label: clean}};
  }

  const year = await prisma.academicYear.create({data: {label: clean}});
  await audit({
    actorId: user.id,
    action: 'academicYear.create',
    entity: 'AcademicYear',
    entityId: year.id,
    after: {label: clean},
  });
  revalidatePath('/sa/years');
  return {ok: true};
}

export async function setYearStatusAction(
  id: string,
  status: 'OPEN' | 'CLOSED',
): Promise<YearActionResult> {
  const user = await requireAction('academicYear.manage');
  const year = await prisma.academicYear.findUnique({where: {id}});
  if (!year) return {ok: false, messageKey: 'gone'};
  const next = status === 'CLOSED' ? 'CLOSED' : 'OPEN';
  if (year.status === next) return {ok: true};

  await prisma.academicYear.update({where: {id}, data: {status: next}});
  await audit({
    actorId: user.id,
    action: next === 'CLOSED' ? 'academicYear.close' : 'academicYear.reopen',
    entity: 'AcademicYear',
    entityId: id,
    before: {status: year.status},
    after: {status: next},
  });
  revalidatePath('/sa/years');
  return {ok: true};
}
