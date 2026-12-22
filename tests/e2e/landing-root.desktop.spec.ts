import {expect, test} from '@playwright/test';
import {DEMO, signIn, signInSuperAdmin} from './helpers/auth';

/**
 * The landing page's signed-in half (D-167). In production Caddy sends `/`
 * with a session cookie to the LMS, not to the landing page, and the LMS's
 * own `/` sends each role home before anything renders. The landing page's
 * own tests (landing/tests) cover the signed-out half.
 */
test.describe('signed-in visitors at / go to their home', () => {
  test('student', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/');
    await expect(page).toHaveURL(/\/s$/);
  });

  test('faculty', async ({page}) => {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto('/');
    await expect(page).toHaveURL(/\/f$/);
  });

  test('super admin', async ({page}) => {
    await signInSuperAdmin(page);
    await page.goto('/');
    await expect(page).toHaveURL(/\/sa$/);
  });
});
