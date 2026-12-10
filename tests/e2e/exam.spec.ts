import {expect, test} from '@playwright/test';
import {DEMO, signIn} from './helpers/auth';

/**
 * The desktop-only guard (spec §10.1, design/ExamDesktopOnly.dc.html).
 *
 * This one spec deliberately runs in BOTH Playwright projects. On the phone
 * project it proves the guard appears; on the desktop one it proves the guard
 * does not — a guard that fired for everybody would pass a phone-only test
 * perfectly and lock the whole college out of their mocks.
 *
 * It builds its own paper rather than looking for one another spec left open,
 * because a test that silently skips proves nothing.
 */

test('an exam opens on a desktop and is refused on a phone', async ({page}, testInfo) => {
  test.slow(); // generating a full mock out of the live bank

  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/practice?tab=mocks');
  await page.getByRole('button', {name: 'Start'}).first().click();
  await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});

  if (testInfo.project.name === 'mobile-chrome') {
    await expect(page.getByRole('heading', {name: 'Open this exam on a desktop'})).toBeVisible();
    await expect(page.getByRole('link', {name: 'Keep revising on my phone'})).toBeVisible();
    // The paper itself never renders, so none of it is in the page.
    await expect(page.getByRole('button', {name: 'Submit paper'})).toHaveCount(0);
    await expect(page.getByRole('timer')).toHaveCount(0);
    return;
  }

  await expect(page.getByRole('heading', {name: 'Open this exam on a desktop'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Start the paper'})).toBeVisible();
});
