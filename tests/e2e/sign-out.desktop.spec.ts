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
    const attempt = await db().attempt.findFirst({
      where: {userId: user.id, paper: {kind: 'FULL_MOCK'}},
      orderBy: {startedAt: 'desc'},
      select: {id: true},
    });
    test.skip(!attempt, 'needs one full mock attempt in the seed or an earlier run');

    await page.goto(`/s/exam/${attempt!.id}`);
    await expect(page.locator('body')).not.toContainText('Sign out');
  });
});
