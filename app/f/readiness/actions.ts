'use server';

import {revalidatePath} from 'next/cache';
import {AUDIT, audit} from '@/lib/audit';
import {requireAction} from '@/lib/auth/current-user';
import type {ErpCheckResult} from '@/lib/importers/erp-check';
import {UnreadableFileError} from '@/lib/importers/table';
import {loadTestInput, writeLoadTest} from '@/lib/readiness/load-test';
import {checkErpFile} from '@/lib/students/erp-check';

/**
 * Launch readiness's two writes (Phase 2 §G6, D-139): the ERP import check,
 * which creates nothing but its audit row, and the super admin's load test
 * record. Each checks its capability again: a server action is its own
 * entry point (lib/rbac.ts).
 */

const MAX_CHECK_BYTES = 5 * 1024 * 1024;

export interface ErpCheckState {
  ok: boolean;
  message?: string;
  fileName?: string;
  result?: ErpCheckResult;
}

export async function checkErpAction(formData: FormData): Promise<ErpCheckState> {
  const me = await requireAction('students.manage');
  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return {ok: false, message: 'empty'};
  if (file.size > MAX_CHECK_BYTES) return {ok: false, message: 'tooLarge'};

  try {
    const result = await checkErpFile(me.id, file.name, new Uint8Array(await file.arrayBuffer()));
    return {ok: true, fileName: file.name, result};
  } catch (error) {
    if (error instanceof UnreadableFileError) return {ok: false, message: 'unreadable'};
    throw error;
  }
}

export async function recordLoadTestAction(input: {
  passed: boolean;
  date: string;
  note: string;
}): Promise<{ok: boolean; message?: string}> {
  const me = await requireAction('settings.manage');
  const parsed = loadTestInput.safeParse(input);
  if (!parsed.success) return {ok: false, message: 'invalid'};

  const record = {
    passed: parsed.data.passed,
    at: parsed.data.date,
    note: parsed.data.note,
    by: me.loginId,
  };
  await writeLoadTest(record);
  await audit({actorId: me.id, action: AUDIT.loadTestRecorded, entity: 'Setting', entityId: 'launch.loadTest', after: record});
  revalidatePath('/sa/readiness');
  revalidatePath('/f/readiness');
  return {ok: true};
}
