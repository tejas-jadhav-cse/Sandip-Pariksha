import {expect, test} from '@playwright/test';
import {DEMO, db, signIn, signInSuperAdmin} from './helpers/auth';

/**
 * Launch readiness and the ERP import check (Phase 2 §G6, D-139).
 *
 * The checklist's thresholds are unit-tested (tests/unit/readiness.test.ts);
 * here: both roles see the page, the super admin can record the load test
 * and a teacher cannot, and the ERP check finds problems without creating
 * anything.
 */

test.describe.configure({mode: 'serial'});

const LOAD_TEST = 'launch.loadTest';
let savedLoadTest: unknown = null;

test.beforeAll(async () => {
  savedLoadTest = (await db().setting.findUnique({where: {key: LOAD_TEST}}))?.value ?? null;
});

test.afterAll(async () => {
  if (savedLoadTest === null) await db().setting.deleteMany({where: {key: LOAD_TEST}});
  else await db().setting.update({where: {key: LOAD_TEST}, data: {value: savedLoadTest as never}});
});

const CHECKS = [
  'Structure',
  'Roadmaps',
  'Question bank',
  'Papers',
  'Students',
  'Faculty and super admin',
  'Live exam rehearsal',
  'Backups',
  'Load test',
];

test('the super admin sees every check and records the load test', async ({page}) => {
  await db().setting.deleteMany({where: {key: LOAD_TEST}});
  await signInSuperAdmin(page);
  await page.goto('/sa/readiness');

  await expect(page.getByRole('heading', {name: 'Launch readiness', level: 1})).toBeVisible();
  for (const name of CHECKS) {
    await expect(page.getByText(name, {exact: true}).first()).toBeVisible();
  }
  await expect(page.getByText(/No load test recorded/)).toBeVisible();
  // The heat table for the seeded Science subject.
  await expect(page.getByRole('heading', {name: /Question bank: .*Science/})).toBeVisible();

  await page.getByRole('textbox', {name: /Numbers worth keeping/}).fill('save p95 140 ms, 350/350');
  await page.getByRole('button', {name: 'Record result'}).click();
  await expect(page.getByText('Recorded.')).toBeVisible();
  await expect(page.getByText(/Passed on .*save p95 140 ms, 350\/350/).first()).toBeVisible();

  const audit = await db().auditLog.findFirst({
    where: {action: 'launch.load_test.recorded'},
    orderBy: {at: 'desc'},
  });
  expect(audit?.after).toMatchObject({passed: true, note: 'save p95 140 ms, 350/350'});
});

test('the ERP check lists problems and creates nothing', async ({page}) => {
  const [students, jobs] = await Promise.all([db().studentProfile.count(), db().importJob.count()]);

  await signInSuperAdmin(page);
  await page.goto('/sa/readiness');

  const csv = [
    'PRN,Full name,Standard,Stream,Division,Academic year',
    'E2EERP0001,One,12,Science,A,2026-27',
    'E2EERP0002,Two,12,Science,Div A,2026-27',
    'E2EERP0001,Three,12,Science,A,2026-27',
    '2.02612E+12,Four,12,Science,A,2026-27',
  ].join('\n');
  await page.locator('input[type=file][accept=".csv,.xlsx"]').setInputFiles({
    name: 'erp-export.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv),
  });
  await page.getByRole('button', {name: 'Check file'}).click();

  await expect(page.getByText(/erp-export\.csv: \d+ errors?/)).toBeVisible();
  await expect(page.getByText('PRN E2EERP0001 appears 2 times.')).toBeVisible();
  await expect(page.getByText(/look like Excel turned them into numbers/)).toBeVisible();
  await expect(page.getByText(/division “Div A” looks like “A”/)).toBeVisible();

  // Nothing made: no student, no import job.
  expect(await db().studentProfile.count()).toBe(students);
  expect(await db().importJob.count()).toBe(jobs);
  expect(await db().studentProfile.count({where: {prn: {startsWith: 'E2EERP'}}})).toBe(0);
});

test('a teacher sees the checks read-only', async ({page}) => {
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/readiness');

  await expect(page.getByRole('heading', {name: 'Launch readiness', level: 1})).toBeVisible();
  await expect(page.getByText(/Read-only/)).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Record the load test'})).toHaveCount(0);
  // Teachers import students, so they get the ERP check.
  await expect(page.getByRole('heading', {name: 'ERP import check'})).toBeVisible();
  // No way into super-admin screens from here.
  await expect(page.locator('a[href="/sa/backups"]')).toHaveCount(0);
  await expect(page.locator('a[href="/sa/faculty"]')).toHaveCount(0);

  await page.goto('/sa/readiness');
  await expect(page.getByRole('heading', {name: 'You are not allowed to open this page'})).toBeVisible();
});
