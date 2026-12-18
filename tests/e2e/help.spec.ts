import {expect, test} from '@playwright/test';
import {DEMO, signIn} from './helpers/auth';

/** The guides and the privacy notice (Phase 2 §G8, D-141). */

test('the sign-in page links to help and privacy', async ({page}) => {
  await page.goto('/login');
  await expect(page.getByRole('link', {name: 'Help'})).toHaveAttribute('href', '/help');
  await expect(page.getByRole('link', {name: 'Privacy'})).toHaveAttribute('href', '/privacy');
});

test('signed out, help is the student guide, with its PDF', async ({page, request}) => {
  await page.goto('/help');
  await expect(page.getByRole('heading', {name: 'Student guide', level: 1})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Joining a live exam'})).toBeVisible();
  const pdf = await request.get('/guides/student-guide-en.pdf');
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toContain('pdf');
});

test('a teacher gets the faculty guide, with its screenshots', async ({page}) => {
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/help');
  await expect(page.getByRole('heading', {name: 'Faculty guide', level: 1})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'The control room'})).toBeVisible();
  await expect(page.getByRole('img', {name: 'The control room'})).toBeVisible();
  await page.getByRole('link', {name: 'Student guide'}).click();
  await expect(page.getByRole('heading', {name: 'Student guide', level: 1})).toBeVisible();
});

test('the privacy notice quotes the retention settings', async ({page}) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', {name: 'Privacy notice', level: 1})).toBeVisible();
  await expect(page.getByRole('cell', {name: /^\d+ months; after that/})).toBeVisible();
  await expect(page.getByText(/\{\{/)).toHaveCount(0);
});
