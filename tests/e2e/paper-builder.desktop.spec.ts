import {expect, test, type Page} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';
import {deletePaper} from '../../lib/papers/service';

/**
 * The paper builder (spec §12.3 `/f/papers`): build a model paper with
 * Auto-fill, see every blueprint cell filled, save it as a draft and publish
 * it; build a live exam paper and see its questions held back (D-62) and the
 * paper offered in Create live exam once it is ready.
 *
 * Needs the seeded SAMPLE bank (every cell fillable three times, M1).
 */

test.describe.configure({mode: 'serial'});

const PREFIX = '[E2E-BUILDER]';
const MODEL = `${PREFIX} Built model paper`;
const LIVE = `${PREFIX} Built live paper`;

async function cleanUp(): Promise<void> {
  const papers = await db().paper.findMany({
    where: {title: {startsWith: PREFIX}},
    select: {id: true, createdById: true},
  });
  // Through the service, so a live paper's reserved questions go back to the bank.
  for (const paper of papers) {
    await deletePaper(paper.createdById ?? 'e2e', paper.id).catch(() => undefined);
  }
}

test.beforeAll(cleanUp);
test.afterAll(cleanUp);

async function startBuilding(page: Page, kind: 'Model paper' | 'Live exam paper') {
  await page.goto('/f/papers?course=SCI');
  const dialog = page.getByTestId('paper-build');
  // A click before hydration opens nothing; open until the dialog shows.
  await expect(async () => {
    await page.getByRole('button', {name: 'Build a paper'}).click();
    await expect(dialog).toBeVisible({timeout: 2_000});
  }).toPass({timeout: 30_000});
  await dialog.getByRole('radio', {name: kind}).click();
  await dialog.getByRole('button', {name: 'Start building'}).click();
  await expect(page).toHaveURL(/\/f\/papers\/build\?/);
}

test('a model paper is auto-filled, saved as a draft and published', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await startBuilding(page, 'Model paper');

  await page.getByRole('textbox', {name: 'Title'}).fill(MODEL);
  await page.getByRole('button', {name: 'Auto-fill from blueprint'}).click();
  await expect(page.getByText('Complete · 80 marks')).toBeVisible();

  await page.getByRole('button', {name: 'Save draft'}).click();
  await expect(page.getByText('Draft saved.').first()).toBeVisible();
  await expect(page).toHaveURL(/\/f\/papers\/[^/]+\/build$/);

  const paper = await db().paper.findFirstOrThrow({
    where: {title: MODEL},
    include: {items: true},
  });
  expect(paper.kind).toBe('MODEL');
  expect(paper.status).toBe('DRAFT');
  expect(paper.totalMarks).toBe(80);
  const per = (section: string) => paper.items.filter((item) => item.section === section).length;
  expect([per('Q1'), per('Q6'), per('Q7'), per('Q8A'), per('Q8B')]).toEqual([10, 4, 8, 2, 2]);
  expect(new Set(paper.items.map((item) => item.questionId)).size).toBe(paper.items.length);

  // Swap one question through the picker.
  await page.getByRole('button', {name: 'Swap question Q1.1', exact: true}).click();
  const picker = page.getByTestId('question-picker');
  await expect(picker).toBeVisible();
  await picker.getByRole('button', {name: 'Use this question'}).click();
  await expect(picker).toBeHidden();

  await page.getByRole('button', {name: 'Publish'}).click();
  await expect(page.getByText(`${MODEL} is published`).first()).toBeVisible();
  await expect(page).toHaveURL(/\/f\/papers\?course=/);
});

test('a live exam paper reserves its questions and is offered for a live exam', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await startBuilding(page, 'Live exam paper');

  await page.getByRole('textbox', {name: 'Title'}).fill(LIVE);
  await page.getByRole('button', {name: 'Auto-fill from blueprint'}).click();
  await expect(page.getByText('Complete · 80 marks')).toBeVisible();
  await page.getByRole('button', {name: 'Save draft'}).click();
  await expect(page.getByText('Draft saved.').first()).toBeVisible();

  const paper = await db().paper.findFirstOrThrow({
    where: {title: LIVE},
    include: {items: {include: {question: {select: {status: true}}}}},
  });
  expect(paper.kind).toBe('LIVE');
  expect(paper.items.every((item) => item.question.status === 'RESERVED')).toBe(true);

  await page.getByRole('button', {name: 'Mark ready'}).click();
  await expect(page.getByText(`${LIVE} is ready`).first()).toBeVisible();

  await page.goto('/f/live/new');
  await page.getByRole('combobox', {name: 'Paper'}).click();
  await expect(
    page.getByRole('option', {name: new RegExp(LIVE.replace(/[[\]]/g, '\\$&'))}),
  ).toBeVisible();
});
