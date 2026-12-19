import {expect, test} from '@playwright/test';
import {DEMO, db, signInSuperAdmin} from './helpers/auth';

/**
 * View as (spec §6, §12.4): the super admin sees a student's pages under a
 * red banner, can change nothing, and every step is in the audit log.
 *
 * The unit tests (tests/unit/view-as.test.ts) hold the ticket, the rules and
 * the middleware's decisions; this walks the whole thing in a browser.
 */

test.describe.configure({mode: 'serial'});

const STUDENT = DEMO.science;

test('a super admin views as a student, read-only, and exits', async ({page}) => {
  const startedAt = new Date();
  const admin = await db().user.findFirstOrThrow({where: {role: 'SUPER_ADMIN'}});
  const student = await db().user.findUniqueOrThrow({where: {loginId: STUDENT.loginId}});
  const languageBefore = student.uiLanguage;

  await signInSuperAdmin(page);

  // Overview links to the start screen; nothing begins until Start.
  await page.getByRole('link', {name: 'View as a student or teacher'}).click();
  await expect(page).toHaveURL(/\/sa\/view-as$/);
  await page.getByRole('textbox', {name: /PRN or faculty ID/}).fill(STUDENT.loginId);
  await page.getByRole('button', {name: 'Find'}).click();
  await expect(page.getByRole('heading', {name: 'Aarav Patil'})).toBeVisible();
  await page.getByRole('button', {name: /Start viewing as Aarav Patil/}).click();

  // The student's home, under the red banner.
  await page.waitForURL((url) => url.pathname === '/s');
  await expect(
    page.getByText(`Viewing as Aarav Patil (${STUDENT.loginId}) — read-only`),
  ).toBeVisible();

  // A write to a route handler is refused, with the refusal's own code.
  const save = await page.request.post('/api/practice/sessions', {
    data: {},
    headers: {origin: new URL(page.url()).origin},
  });
  expect(save.status()).toBe(403);
  expect((await save.json()).code).toBe('view-as-read-only');

  // A server action is refused too: sign out is one, so it says Exit first.
  await page.getByRole('button', {name: 'Sign out'}).first().click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Sign out'}).click();
  await expect(page.getByText('Not saved: view as is read-only')).toBeVisible();

  // The language switch changes this browser only, never the student's account.
  await page.goto('/s');
  await page.getByRole('radio', {name: 'मराठी'}).click();
  await expect
    .poll(async () => (await db().user.findUniqueOrThrow({where: {id: student.id}})).uiLanguage)
    .toBe(languageBefore);
  await page.getByRole('radio', {name: 'English'}).click();

  // The exam screen stays closed.
  await page.goto('/s/exam/not-a-real-attempt');
  await expect(page.getByText('Exam screens stay closed in view as')).toBeVisible();

  // Super-admin pages are not the student's.
  await page.goto('/sa/faculty');
  await expect(
    page.getByRole('heading', {name: 'You are not allowed to open this page'}),
  ).toBeVisible();

  // Exit: back to the start screen, as the super admin, no banner.
  await page.getByRole('button', {name: 'Exit'}).click();
  await page.waitForURL((url) => url.pathname === '/sa/view-as');
  await expect(page.getByText(/Viewing as/)).toHaveCount(0);

  // Everything above is in the audit log under the super admin's name.
  const rows = await db().auditLog.findMany({
    where: {actorId: admin.id, entityId: student.id, at: {gte: startedAt}},
    orderBy: {at: 'asc'},
  });
  const actions = rows.map((row) => row.action);
  expect(actions[0]).toBe('viewAs.start');
  expect(actions).toContain('viewAs.page');
  expect(actions).toContain('viewAs.blockedWrite');
  expect(actions.at(-1)).toBe('viewAs.end');
});

test('a super admin cannot view as another super admin', async ({page}) => {
  const admin = await db().user.findFirstOrThrow({where: {role: 'SUPER_ADMIN'}});
  await signInSuperAdmin(page);
  await page.goto('/sa/view-as');
  await page.getByRole('textbox', {name: /PRN or faculty ID/}).fill(admin.loginId);
  await page.getByRole('button', {name: 'Find'}).click();
  await expect(page.getByText('This is your own account.')).toBeVisible();
  await expect(page.getByRole('button', {name: /Start viewing as/})).toBeDisabled();
});
