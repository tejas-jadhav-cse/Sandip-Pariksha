import {expect, test} from '@playwright/test';
import {DEMO, db, signIn, signInSuperAdmin} from './helpers/auth';

/**
 * Pilot feedback, end to end (Phase 2 §G7, D-140): the super admin turns it
 * on for one batch, a student in it sends an answer, the super admin reads
 * it and downloads it, and turning it off takes the button away.
 */

test.describe.configure({mode: 'serial'});

const MARK = `e2e-feedback-${Date.now()}`;
const KEYS = ['pilotFeedback', 'pilotFeedback.faculty'];
let saved: {key: string; value: unknown}[] = [];
let batch: {id: string; name: string; pilotFeedback: boolean};
let language = 'en';

test.beforeAll(async () => {
  saved = await db().setting.findMany({where: {key: {in: KEYS}}});
  const student = await db().studentProfile.findUniqueOrThrow({
    where: {prn: DEMO.science.loginId},
    select: {
      userId: true,
      user: {select: {uiLanguage: true}},
      batches: {select: {batch: {select: {id: true, name: true, pilotFeedback: true}}}},
    },
  });
  batch = student.batches[0]!.batch;
  // The assertions read English; the account's own language is put back.
  language = student.user.uiLanguage;
  await db().user.update({where: {id: student.userId}, data: {uiLanguage: 'en'}});
});

test.afterAll(async () => {
  await db().setting.deleteMany({where: {key: {in: KEYS}}});
  for (const row of saved) {
    await db().setting.create({data: {key: row.key, value: row.value as never}});
  }
  await db().batch.update({where: {id: batch.id}, data: {pilotFeedback: batch.pilotFeedback}});
  await db().feedback.deleteMany({where: {improve: {contains: MARK}}});
  await db().user.update({where: {loginId: DEMO.science.loginId}, data: {uiLanguage: language}});
});

test('off by default: no button for a student', async ({page}) => {
  await db().setting.deleteMany({where: {key: {in: KEYS}}});
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/practice');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.getByRole('button', {name: 'Feedback'})).toHaveCount(0);
});

test('the super admin turns it on for one batch', async ({page}) => {
  await signInSuperAdmin(page);
  await page.goto('/sa/feedback');
  await expect(page.getByRole('heading', {name: 'Pilot feedback', level: 1})).toBeVisible();

  await page.getByRole('switch', {name: /Collect pilot feedback/}).click();
  await expect(page.getByText('Collecting')).toBeVisible();
  await page.getByRole('switch', {name: `Pilot feedback for ${batch.name}`}).click();
  await expect.poll(async () => (await db().batch.findUnique({where: {id: batch.id}}))?.pilotFeedback).toBe(true);
});

test('a student in the pilot batch sends feedback', async ({page}) => {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/practice');
  await page.getByRole('button', {name: 'Feedback'}).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', {name: 'Tell us how it is going'})).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Send'})).toBeDisabled();
  await dialog.getByRole('radio', {name: '4'}).click();
  await dialog.getByRole('textbox', {name: /What was confusing/}).fill('Where the chapter test starts');
  await dialog.getByRole('textbox', {name: /What should we improve/}).fill(`Bigger buttons ${MARK}`);
  await dialog.getByRole('button', {name: 'Send'}).click();
  await expect(dialog.getByText('Thank you. Your feedback has been sent.')).toBeVisible();

  const row = await db().feedback.findFirst({where: {improve: {contains: MARK}}});
  expect(row).toMatchObject({rating: 4, role: 'STUDENT', page: '/s/practice'});
});

test('the exam screen never shows it', async ({page}) => {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/tests');
  await page.getByRole('button', {name: /^(Start|Resume)$/}).first().click(); // an open mock is resumed (D-144)
  await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.getByRole('button', {name: 'Feedback'})).toHaveCount(0);
});

test('a teacher gets the teaching questions', async ({page}) => {
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/students');
  await page.getByRole('button', {name: 'Feedback'}).click();
  await expect(
    page.getByRole('dialog').getByText('How well does the platform support your teaching?').first(),
  ).toBeVisible();
});

test('the super admin reads and downloads it, then turns it off', async ({page}) => {
  await signInSuperAdmin(page);
  await page.goto('/sa/feedback');
  await expect(page.getByRole('cell', {name: new RegExp(MARK)})).toBeVisible();

  const csv = await page.request.get('/api/feedback/export.csv');
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toContain('text/csv');
  expect(await csv.text()).toContain(MARK);

  await page.getByRole('switch', {name: /Collect pilot feedback/}).click();
  await expect(page.getByText('Off', {exact: true})).toBeVisible();

  // The answers stay.
  expect(await db().feedback.count({where: {improve: {contains: MARK}}})).toBe(1);
});

test('off again: the student no longer sees the button', async ({page}) => {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/practice');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.getByRole('button', {name: 'Feedback'})).toHaveCount(0);
});
