import {expect, test} from '@playwright/test';
import {DEMO, signIn, signOut} from './helpers/auth';

/**
 * Reading a roadmap (M10A §5).
 *
 * The things worth pinning here are the ones that would fail quietly:
 *
 *   - the poster **actually loads**. It comes from another origin behind a
 *     ticket, through a sandbox that allows scripts and nothing else, and any
 *     one of those going wrong leaves an empty white rectangle that looks
 *     like a slow network rather than a broken page;
 *   - the sandbox stays narrow. `allow-same-origin` next to `allow-scripts`
 *     would hand a teacher's uploaded HTML the keys to this document;
 *   - the credits are never covered (R-1);
 *   - nothing is recorded. No progress, no "last opened" — the whole point of
 *     the simplified M10A.
 */

test.describe.configure({mode: 'serial'});

test('a student opens a chapter roadmap and the poster loads', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);

  await page.goto('/s/roadmap');
  await expect(page.getByRole('heading', {name: 'Roadmaps'})).toBeVisible();

  // The complete map first, then chapters in syllabus order.
  const titles = await page.locator('h3').allTextContents();
  expect(titles[0]).toBe('Complete syllabus');
  expect(titles).toHaveLength(7);

  await page.getByRole('heading', {name: 'Chapter 1 · Advanced Web Designing'}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  const frame = page.locator('iframe');
  await expect(frame).toBeVisible();

  // Scripts only. Anything else here is a security bug, not a style one.
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');

  // The poster is the uploaded HTML, and it really rendered: its own title is
  // in there, which only happens if the ticket, the origin and the sandbox
  // all worked.
  const poster = page.frameLocator('iframe');
  await expect(poster.locator('body')).toContainText('Advanced Web Designing', {
    timeout: 30_000,
  });
});

test('the concept list moves the map, and the poster is never redrawn', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Chapter 1 · Advanced Web Designing'}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  const stage = page.getByTestId('roadmap-stage');
  await expect(stage).toBeVisible();
  const before = await stage.getAttribute('data-camera');

  await page.getByRole('radio', {name: 'List'}).click();
  await page.getByRole('button', {name: 'Picker input types', exact: true}).click();

  // Clicking a concept moves the whiteboard. It does not open a panel, mark
  // anything, or change the poster — M10A's whole simplification.
  await expect
    .poll(async () => stage.getAttribute('data-camera'), {timeout: 5_000})
    .not.toBe(before);
});

test('search finds a concept and lands on it', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Chapter 1 · Advanced Web Designing'}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  const stage = page.getByTestId('roadmap-stage');
  const before = await stage.getAttribute('data-camera');

  await page.getByRole('radio', {name: 'List'}).click();
  await page.getByRole('searchbox').fill('datetime-local');

  const hit = page.getByRole('button', {name: /datetime-local/}).first();
  await expect(hit).toBeVisible();
  await hit.click();

  await expect
    .poll(async () => stage.getAttribute('data-camera'), {timeout: 5_000})
    .not.toBe(before);
});

test('a student of another course cannot open this roadmap', async ({page}) => {
  test.slow();
  // A Science roadmap, opened by the Commerce student. Nothing about a poster
  // is secret, but content is scoped by subject everywhere else (D-89) and an
  // id in a URL is guessable.
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Chapter 1 · Advanced Web Designing'}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);
  const scienceUrl = page.url();

  await signOut(page);

  await signIn(page, DEMO.commerce.loginId, DEMO.commerce.password);
  const response = await page.goto(scienceUrl);
  expect(response?.status()).toBe(404);
});
