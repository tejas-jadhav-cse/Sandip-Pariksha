import AxeBuilder from '@axe-core/playwright';
import {expect, test} from '@playwright/test';
import {DEMO, signIn} from './helpers/auth';

/**
 * The redesigned student Home on a phone (D-121): nothing scrolls sideways at
 * 390 or 360 wide, and the notes open in a bottom sheet from the button in
 * the page header's corner (D-137).
 */

test.beforeEach(async ({page}) => {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
});

for (const width of [390, 360]) {
  test(`does not scroll sideways at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 800});
    await page.goto('/s');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test('notes open in a bottom sheet from the header button', async ({page}) => {
  await page.setViewportSize({width: 390, height: 800});
  await page.goto('/s');
  await page.getByRole('button', {name: /^Open notes/}).click();
  const sheet = page.getByRole('dialog', {name: 'Notes'});
  await expect(sheet).toBeVisible();

  const input = sheet.getByRole('textbox', {name: 'Add a note'});
  await input.fill('Phone note');
  await input.press('Enter');
  await expect(sheet.getByRole('region', {name: 'To do'}).getByText('Phone note')).toBeVisible();

  // On a phone the menu moves a note (dragging would fight the scroll).
  await sheet.getByRole('button', {name: 'Move or label: Phone note'}).click();
  await page.getByRole('menuitem', {name: 'Move to Doing'}).click();
  await expect(sheet.getByRole('region', {name: 'Doing'}).getByText('Phone note')).toBeVisible();

  await sheet.getByRole('button', {name: 'Delete note'}).click();
  await expect(sheet.getByText('Phone note')).toHaveCount(0);
});

test('Home passes an axe check on a phone', async ({page}) => {
  await page.setViewportSize({width: 390, height: 800});
  await page.goto('/s');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  const results = await new AxeBuilder({page})
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('nextjs-portal')
    .analyze();
  expect(results.violations).toEqual([]);
});
