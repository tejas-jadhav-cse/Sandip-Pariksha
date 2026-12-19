import {expect, test} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';

/**
 * Sign out is red and asks first (v2 §2), for every role, and there is no
 * way to it from a timed paper.
 */

test.describe('sign out asks first', () => {
  test('a student: Cancel is focused, Esc and Cancel change nothing', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s');

    const button = page.getByRole('button', {name: 'Sign out'});
    // The destructive variant, not a ghost button.
    await expect(button).toHaveAttribute('data-variant', 'destructive');

    await button.click();
    const dialog = page.getByRole('alertdialog', {name: 'Sign out?'});
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("You'll need your PRN and password");
    await expect(dialog.getByRole('button', {name: 'Cancel'})).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await button.click();
    await dialog.getByRole('button', {name: 'Cancel'}).click();
    await expect(dialog).toBeHidden();

    // Still signed in.
    await page.goto('/s/progress');
    await expect(page).toHaveURL(/\/s\/progress$/);
  });

  test('faculty are told about their login ID, and Sign out signs out', async ({page}) => {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto('/f');

    await page.getByRole('button', {name: 'Sign out'}).click();
    const dialog = page.getByRole('alertdialog', {name: 'Sign out?'});
    await expect(dialog).toContainText("You'll need your login ID and password");
    await dialog.getByRole('button', {name: 'Sign out'}).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('there is no sign out on the exam screen', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    const user = await db().user.findUniqueOrThrow({
      where: {loginId: DEMO.science.loginId},
      select: {id: true},
    });
    // An attempt that is still open: a submitted (or timed-out) paper sends
    // the exam route on to its result page, which has the sidebar and its
    // Sign out — the newest full mock is often one another spec submitted.
    const open = await db().attempt.findFirst({
      where: {
        userId: user.id,
        status: 'IN_PROGRESS',
        paper: {kind: 'FULL_MOCK'},
        OR: [{deadlineAt: null}, {deadlineAt: {gt: new Date(Date.now() + 5 * 60_000)}}],
      },
      orderBy: {startedAt: 'desc'},
      select: {id: true},
    });

    if (open) {
      await page.goto(`/s/exam/${open.id}`);
    } else {
      await page.goto('/s/tests');
      await page.getByRole('button', {name: /^(Start|Resume)$/}).first().click(); // an open mock is resumed (D-144)
    }
    await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});
    await expect(page.locator('body')).not.toContainText('Sign out');
  });
});
