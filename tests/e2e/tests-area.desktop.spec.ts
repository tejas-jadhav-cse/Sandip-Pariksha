import {expect, test} from '@playwright/test';
import {PaperKind, PubStatus} from '@prisma/client';
import {DEMO, db, signIn} from './helpers/auth';
import {aScienceFullMock} from './helpers/papers';

/**
 * The Tests area (v2 §3): three tabs, the old routes redirect, Papers is one
 * list with both badge kinds, and "Build your own" opens the builder.
 */

const MARK = 'E2E-TESTS-AREA';
let modelId = '';
let pyqId = '';

test.describe.configure({mode: 'serial'});

test.beforeAll(async () => {
  // Two faculty papers, built from the items of a full mock the seed or an
  // earlier run drew for the Science stream.
  const source = await aScienceFullMock();
  const make = (kind: PaperKind, title: string, settings: object) =>
    db().paper.create({
      data: {
        title,
        kind,
        streamId: source.streamId,
        durationMin: 150,
        totalMarks: 80,
        status: PubStatus.PUBLISHED,
        settings: {examScreen: true, ...settings},
        items: {create: source.items},
      },
      select: {id: true},
    });
  modelId = (await make(PaperKind.MODEL, `${MARK} model paper`, {})).id;
  pyqId = (await make(PaperKind.PYQ, `${MARK} March paper`, {pyqYear: 'March 2023'})).id;
});

test.afterAll(async () => {
  const ids = [modelId, pyqId].filter(Boolean);
  const attempts = await db().attempt.findMany({where: {paperId: {in: ids}}, select: {id: true}});
  await db().response.deleteMany({where: {attemptId: {in: attempts.map((row) => row.id)}}});
  await db().attempt.deleteMany({where: {paperId: {in: ids}}});
  await db().paperItem.deleteMany({where: {paperId: {in: ids}}});
  await db().paper.deleteMany({where: {id: {in: ids}}});
});

test.beforeEach(async ({page}) => {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
});

test('the menu is in the owner’s order', async ({page}) => {
  await page.goto('/s');
  const nav = page.getByRole('navigation').first();
  const labels = await nav.getByRole('link').allInnerTexts();
  const wanted = ['Home', 'Syllabus & roadmaps', 'Practice', 'Tests', 'Live exam', 'My progress'];
  expect(labels.map((label) => label.trim()).filter((label) => wanted.includes(label))).toEqual(
    wanted,
  );
});

test('Mock test is the default tab and Build your own opens the builder', async ({page}) => {
  await page.goto('/s/tests');
  await expect(page.getByRole('button', {name: 'Mock test'})).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(page.getByRole('button', {name: 'Mock test'})).toBeVisible();
  await expect(page.getByRole('heading', {name: /^Mock test · /})).toBeVisible();

  // A click during hydration can be dropped, so click until it navigates.
  await expect(async () => {
    if (!/\/s\/tests\/build$/.test(page.url())) {
      await page.getByRole('link', {name: 'Build your own'}).click();
    }
    await expect(page).toHaveURL(/\/s\/tests\/build$/, {timeout: 5_000});
  }).toPass({timeout: 30_000});
  await expect(page.getByRole('heading', {name: 'Choose chapters'})).toBeVisible();
});

test('Papers is one list with a Model paper badge and a PYQ year badge', async ({page}) => {
  await page.goto('/s/tests?tab=papers');
  await expect(page.getByRole('button', {name: 'Papers'})).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('button', {name: 'Papers'})).toBeVisible();

  const pyq = page.locator('section, article, div').filter({
    has: page.getByRole('heading', {name: `${MARK} March paper`}),
  });
  await expect(pyq.getByText('PYQ 2023').first()).toBeVisible();
  const model = page.locator('section, article, div').filter({
    has: page.getByRole('heading', {name: `${MARK} model paper`}),
  });
  await expect(model.getByText('Model paper').first()).toBeVisible();

  // Newest first: the PYQ was created after the model paper.
  // Paper cards are level-3 headings: a card title in a grid (D-120).
  const headings = await page.getByRole('heading', {level: 3}).allInnerTexts();
  expect(headings.indexOf(`${MARK} March paper`)).toBeLessThan(
    headings.indexOf(`${MARK} model paper`),
  );
});

test('a paper starts in the exam screen', async ({page}) => {
  await page.goto('/s/tests?tab=papers');
  const card = page.locator('section, article, div').filter({
    has: page.getByRole('heading', {name: `${MARK} March paper`}),
  });
  await card.getByRole('button', {name: 'Start'}).last().click();
  await expect(page).toHaveURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});
});

test('Test series explains its windows', async ({page}) => {
  await page.goto('/s/tests?tab=series');
  await expect(page.getByRole('button', {name: 'Test series'})).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(page.getByRole('button', {name: 'Test series'})).toBeVisible();
  await expect(page.getByText(/You can sit it once while it is open/)).toBeVisible();
});

test('old routes land on the new tabs', async ({page}) => {
  const cases: [string, RegExp][] = [
    ['/s/practice/mocks', /\/s\/tests$/],
    ['/s/practice?tab=mocks', /\/s\/tests$/],
    ['/s/practice?tab=model', /\/s\/tests\?tab=papers$/],
    ['/s/practice?tab=pyq', /\/s\/tests\?tab=papers$/],
    ['/s/practice?tab=series', /\/s\/tests\?tab=series$/],
    ['/s/practice?tab=custom', /\/s\/tests\/build$/],
  ];
  for (const [from, to] of cases) {
    await page.goto(from);
    await expect(page, from).toHaveURL(to);
  }
});
