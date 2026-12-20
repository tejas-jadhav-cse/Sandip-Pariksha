import AxeBuilder from '@axe-core/playwright';
import {type Page, expect, test} from '@playwright/test';
import {DEMO, db, signIn, signInSuperAdmin, signOut} from './helpers/auth';

/**
 * The launch accessibility pass (Phase 2 §G1.5): axe on the screens a student
 * and a teacher spend their time on. Serious and critical violations fail the
 * build; moderate and minor ones are left to the review.
 *
 * Content inside the roadmap poster frame is a separate, sandboxed origin
 * (M10A §6) made outside the platform, so it is excluded: the frame is
 * checked, what the teacher uploaded into it is not.
 */

test.describe.configure({mode: 'serial'});
// A dozen pages a test, each compiled on first visit by the dev server.
test.setTimeout(300_000);

async function seriousViolations(page: Page) {
  const result = await new AxeBuilder({page})
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    // The dev server's own overlay is not part of the app.
    .exclude('nextjs-portal')
    .exclude('iframe')
    .analyze();
  return result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
    }));
}

async function check(page: Page, path: string, {headingHidden = false} = {}) {
  await page.goto(path);
  // The board-style exam pages title themselves the board's way; their h1 is
  // there for a screen reader only (D-152).
  if (headingHidden) await expect(page.locator('h1').first()).toBeAttached();
  else await expect(page.locator('h1').first()).toBeVisible();
  // Let client effects (counts, charts) settle before reading the tree. A
  // screen with a live socket never goes quiet, so this is bounded.
  await page.waitForLoadState('networkidle', {timeout: 5_000}).catch(() => undefined);
  expect(await seriousViolations(page), path).toEqual([]);
}

test('sign-in, About, help and privacy', async ({page}) => {
  await signOut(page);
  await check(page, '/login');
  await check(page, '/about');
  await check(page, '/help');
  await check(page, '/help?guide=faculty');
  await check(page, '/privacy');
});

test('student screens', async ({page}) => {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.waitForURL(/\/s$/);
  for (const path of ['/s', '/s/practice', '/s/tests', '/s/roadmap', '/s/progress']) {
    await check(page, path);
  }
});

test('the exam screen and the result page', async ({page}) => {
  // A mock left open by another spec would be resumed past its instructions;
  // expired, Start closes it and begins a fresh one (D-55, D-144).
  const student = await db().user.findUniqueOrThrow({where: {loginId: DEMO.science.loginId}});
  await db().attempt.updateMany({
    where: {
      userId: student.id,
      status: 'IN_PROGRESS',
      deadlineAt: {not: null},
      paper: {kind: 'FULL_MOCK'},
    },
    data: {deadlineAt: new Date(Date.now() - 120_000)},
  });
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/tests');
  await page
    .getByRole('button', {name: /^(Start|Resume)$/})
    .first()
    .click(); // an open mock is resumed (D-144)
  await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});
  const attemptId = page.url().split('/').pop()!;

  // The instructions page.
  await check(page, `/s/exam/${attemptId}`, {headingHidden: true});

  await page.getByRole('checkbox', {name: 'I have read the instructions'}).click();
  await page.getByRole('button', {name: 'START EXAM'}).click();
  await expect(page.getByRole('heading', {name: /^Question /})).toBeVisible();
  expect(await seriousViolations(page), 'exam screen').toEqual([]);

  await page.getByRole('button', {name: 'Finish Exam'}).click();
  await expect(page.getByRole('heading', {name: 'Finish Exam Confirmation'})).toBeVisible();
  // The dialog fades in; axe reading contrast mid-fade sees half-opaque text.
  await page.waitForTimeout(600);
  expect(await seriousViolations(page), 'submit dialog').toEqual([]);
  await page.getByRole('button', {name: 'Yes', exact: true}).click();
  await expect(page).toHaveURL(new RegExp(`/s/result/${attemptId}$`), {timeout: 60_000});
  await check(page, `/s/result/${attemptId}`);
});

// Two halves of the faculty area, each in its own five-minute budget: axe on
// thirteen pages (flags keeps three layouts in the page) ran past one.
const FACULTY_SCREENS = [
  ['/f', '/f/students', '/f/batches', '/f/structure', '/f/roadmaps', '/f/questions'],
  [
    '/f/papers',
    '/f/live',
    '/f/live/new',
    '/f/checking',
    '/f/analytics',
    '/f/flags',
    '/f/readiness',
  ],
];

for (const [index, paths] of FACULTY_SCREENS.entries()) {
  test(`faculty screens, part ${index + 1}`, async ({page}) => {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.waitForURL(/\/f$/);
    for (const path of paths) {
      await check(page, path);
    }
  });
}

test('super-admin screens, including the three added for launch', async ({page}) => {
  await signInSuperAdmin(page);
  for (const path of [
    '/sa',
    '/sa/years',
    '/sa/rules',
    '/sa/integrity',
    '/sa/settings',
    '/sa/backups',
    '/sa/system',
    '/sa/readiness',
    '/sa/feedback',
  ]) {
    await check(page, path);
  }
});
