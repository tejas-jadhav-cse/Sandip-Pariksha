import {expect, test} from '@playwright/test';
import {DEMO, signIn} from './helpers/auth';

/**
 * Student Home v2 (§0, §1): the greeting, the search pop-up and the activity
 * map — and the things that were taken off.
 */

test.describe('student Home v2', () => {
  test.beforeEach(async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s');
  });

  test('greets by name and class, with no unread count and no resume-where-you-left card', async ({
    page,
  }) => {
    await expect(
      page.getByRole('heading', {level: 1, name: /^Good (morning|afternoon|evening), Aarav$/}),
    ).toBeVisible();
    await expect(page.getByText('12th Science · Division A')).toBeVisible();
    await expect(page.getByText(/\d+ new$/)).toHaveCount(0);
    await expect(page.getByText(/continue\s+learning/i)).toHaveCount(0);
  });

  test('shows a 20-week activity map with a text summary', async ({page}) => {
    await expect(page.getByRole('group', {name: 'Activity over the last 20 weeks'})).toBeVisible();
    await expect(page.getByText(/active days? in the last 20 weeks$/)).toBeVisible();
    // Every square has its own label: "14 Dec: …".
    const today = page.locator('[data-day]').last();
    await expect(today).toHaveAttribute('aria-label', /^\d{1,2} [A-Z][a-z]{2}: /);
  });

  test('opens the search pop-up from the bar, Ctrl+K and /, and closes on Esc', async ({page}) => {
    const dialog = page.getByRole('dialog', {name: 'Search'});

    await page.getByRole('button', {name: /Search roadmaps, concepts/}).click();
    await expect(dialog).toBeVisible();
    // The bar opens the pop-up; it does not navigate.
    await expect(page).toHaveURL(/\/s$/);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.keyboard.press('Control+k');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');

    await page.locator('body').press('/');
    await expect(dialog).toBeVisible();
  });

  test('finds results as the student types, and Enter opens one', async ({page}) => {
    await page.keyboard.press('Control+k');
    const input = page.getByRole('combobox', {name: 'Search'});
    await input.fill('event');

    const list = page.getByRole('listbox');
    await expect(list.getByText('Concepts', {exact: true})).toBeVisible();
    await expect(list.getByRole('option', {name: /See all results for “event”/})).toBeVisible();

    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(page).not.toHaveURL(/\/s$/);

    // The search is remembered in this browser only.
    const recent = await page.evaluate(() => localStorage.getItem('lms.recentSearches'));
    expect(JSON.parse(recent ?? '[]')).toContain('event');
  });
});
