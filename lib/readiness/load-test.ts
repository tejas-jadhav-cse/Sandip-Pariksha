import {z} from 'zod';
import {prisma} from '../prisma';

/**
 * The owner's word on the load test (Phase 2 §G6, D-139).
 *
 * The test runs from another PC against the real server
 * (docs/runbook/load-test.md), so nothing here can see its result. The super
 * admin records it on Launch readiness after reading the report: passed or
 * not, when, and the numbers worth keeping. The latest record is the one
 * that counts; each one is audited.
 */

export const LOAD_TEST_KEY = 'launch.loadTest';

export const loadTestInput = z.object({
  passed: z.boolean(),
  /** YYYY-MM-DD, the day it was run. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().max(500),
});

export interface LoadTestRecord {
  passed: boolean;
  /** The day it was run, YYYY-MM-DD. */
  at: string;
  note: string;
  /** Who recorded it (a login id). */
  by: string;
}

export async function readLoadTest(): Promise<LoadTestRecord | null> {
  try {
    const row = await prisma.setting.findUnique({where: {key: LOAD_TEST_KEY}});
    const value = row?.value as Partial<LoadTestRecord> | null | undefined;
    if (!value || typeof value.passed !== 'boolean' || typeof value.at !== 'string') return null;
    return {passed: value.passed, at: value.at, note: value.note ?? '', by: value.by ?? ''};
  } catch {
    return null;
  }
}

export async function writeLoadTest(record: LoadTestRecord): Promise<void> {
  await prisma.setting.upsert({
    where: {key: LOAD_TEST_KEY},
    create: {key: LOAD_TEST_KEY, value: record as unknown as object},
    update: {value: record as unknown as object},
  });
}
