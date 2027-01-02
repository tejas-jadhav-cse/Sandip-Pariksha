import {expect, test, type Page} from '@playwright/test';
import {DEMO, db, signIn, signOut} from './helpers/auth';
import {deletePaper} from '../../lib/papers/service';

/**
 * Papers generated from the question bank (D-171): a practice paper to a
 * difficulty mix, students seeing it at once, a live exam's paper drawn in the
 * live exam form and drawn again, and a sat paper refusing to be deleted.
 *
 * Needs the seeded SAMPLE bank (every cell fillable three times, M1).
 */

test.describe.configure({mode: 'serial'});

const PREFIX = '[E2E-PAPERS]';
const PRACTICE = `${PREFIX} Practice paper`;
const LIVE = `${PREFIX} Live paper`;

async function cleanUp(): Promise<void> {
  const papers = await db().paper.findMany({
    where: {title: {startsWith: PREFIX}},
    select: {id: true, createdById: true},
  });
  await db().attempt.deleteMany({where: {paperId: {in: papers.map((paper) => paper.id)}}});
  // Through the service, so a live paper's reserved questions go back to the bank.
  for (const paper of papers) await deletePaper(paper.createdById ?? 'e2e', paper.id);
}

/**
 * What was held back before this file ran. The seed's demo live exam shares a
 * few questions with the open bank, and one a live paper here reserves stays
 * held for that exam afterwards, which would starve the specs that follow.
 */
let heldBefore: string[] = [];

test.beforeAll(async () => {
  await cleanUp();
  const held = await db().question.findMany({where: {status: 'RESERVED'}, select: {id: true}});
  heldBefore = held.map((question) => question.id);
});

test.afterAll(async () => {
  await cleanUp();
  await db().question.updateMany({
    where: {status: 'RESERVED', id: {notIn: heldBefore}},
    data: {status: 'PUBLISHED'},
  });
});

/** Opens the practice paper's menu and hands back one item of it. */
async function menuItem(page: Page, name: string | RegExp) {
  const item = page.getByRole('menuitem', {name, exact: true}).filter({visible: true});
  // A click before hydration opens nothing; open until the item shows.
  await expect(async () => {
    await page.getByRole('button', {name: `More actions for ${PRACTICE}`}).click();
    await expect(item).toBeVisible({timeout: 2_000});
  }).toPass({timeout: 30_000});
  return item;
}

/** Create live exam, set to generate a Science paper under this title. */
async function newLiveExam(page: Page, title: string) {
  await page.goto('/f/live/new');
  const science = page.getByRole('option', {name: /Science/});
  await expect(async () => {
    await page.getByRole('combobox', {name: 'Course'}).click();
    await expect(science).toBeVisible({timeout: 2_000});
  }).toPass({timeout: 30_000});
  await science.click();
  await page.getByRole('textbox', {name: 'Title shown to students'}).fill(title);
}

/** Types a percentage and commits it, as leaving the field does. */
async function share(page: Page, level: 'Easy' | 'Medium' | 'Hard', value: number) {
  const field = page.getByRole('spinbutton', {name: level}).or(page.getByLabel(level));
  await field.first().fill(String(value));
  await field.first().press('Tab');
}

async function expectShares(page: Page, easy: number, medium: number, hard: number) {
  for (const [level, value] of [
    ['Easy', easy],
    ['Medium', medium],
    ['Hard', hard],
  ] as const) {
    await expect(page.getByLabel(level).first()).toHaveValue(String(value));
  }
}

test('a practice paper is generated to the percentages, and students see it', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/papers?course=SCI');

  // Nothing is built or uploaded by hand any more.
  await expect(page.getByRole('button', {name: /Build a paper|Upload a paper/})).toHaveCount(0);
  await page.getByRole('link', {name: 'Generate paper'}).click();
  await expect(page).toHaveURL(/\/f\/papers\/generate\?course=/, {timeout: 45_000});

  await page.getByRole('textbox', {name: 'Name'}).fill(PRACTICE);

  // One set: the rest is split. A second set: the third is what remains.
  await expectShares(page, 30, 50, 20);
  await expect(async () => {
    await share(page, 'Easy', 40);
    await expectShares(page, 40, 30, 30);
  }).toPass();
  await share(page, 'Medium', 50);
  await expectShares(page, 40, 50, 10);
  await expect(page.getByText('About 23 easy, 29 medium and 6 hard questions')).toBeVisible();

  await page.getByRole('button', {name: 'Generate paper'}).click();
  await expect(page).toHaveURL(/\/f\/papers\/(?!generate)[^/?]+$/, {timeout: 60_000});
  await expect(page.getByText('Difficulty: 23 easy · 29 medium · 6 hard')).toBeVisible();

  const paper = await db().paper.findFirstOrThrow({
    where: {title: PRACTICE},
    include: {items: {include: {question: {select: {difficulty: true, status: true}}}}},
  });
  expect([paper.kind, paper.status, paper.totalMarks]).toEqual(['MODEL', 'PUBLISHED', 80]);
  const per = (section: string) => paper.items.filter((item) => item.section === section).length;
  expect([per('Q1'), per('Q6'), per('Q7'), per('Q8A'), per('Q8B')]).toEqual([10, 4, 8, 2, 2]);
  const at = (level: string) =>
    paper.items.filter((item) => item.question.difficulty === level).length;
  expect([at('EASY'), at('MEDIUM'), at('HARD')]).toEqual([23, 29, 6]);
  expect(new Set(paper.items.map((item) => item.questionId)).size).toBe(58);
  await signOut(page);

  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/tests?tab=papers');
  const card = page.getByTestId('paper-card').filter({hasText: PRACTICE});
  await expect(card.getByText('Practice paper', {exact: true})).toBeVisible();
});

test('unpublish hides it from students, and it can be published again', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/papers?course=SCI');
  await (await menuItem(page, 'Unpublish')).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Unpublish'}).click();
  await expect(page.getByText(`${PRACTICE} is hidden from students again`).first()).toBeVisible();
  expect((await db().paper.findFirstOrThrow({where: {title: PRACTICE}})).status).toBe('DRAFT');

  await (await menuItem(page, 'Publish')).click();
  await expect(page.getByText(`${PRACTICE} is published`).first()).toBeVisible();
});

test('a live exam draws its own paper, and drawing again replaces it', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await newLiveExam(page, LIVE);

  const reserved = () => db().question.count({where: {status: 'RESERVED'}});
  const before = await reserved();

  await page.getByRole('button', {name: 'Generate paper'}).click();
  await expect(page.getByRole('button', {name: 'Generate again'})).toBeVisible();
  const first = await db().paper.findFirstOrThrow({
    where: {title: LIVE},
    include: {items: {include: {question: {select: {status: true}}}}},
  });
  expect([first.kind, first.status]).toEqual(['LIVE', 'PUBLISHED']);
  expect(first.items.every((item) => item.question.status === 'RESERVED')).toBe(true);
  expect(await reserved()).toBe(before + 58);

  await page.getByRole('button', {name: 'Generate again'}).click();
  await expect
    .poll(async () => (await db().paper.findMany({where: {title: LIVE}})).map((paper) => paper.id))
    .not.toContain(first.id);
  const [second, ...others] = await db().paper.findMany({
    where: {title: LIVE},
    include: {items: true},
  });
  expect(others).toEqual([]);
  // The first draw's questions are back in the bank; only the second's are held.
  expect(await reserved()).toBe(before + 58);
  const firstIds = new Set(first.items.map((item) => item.questionId));
  expect(second!.items.some((item) => !firstIds.has(item.questionId))).toBe(true);
});

test('a live paper can be exactly the questions and minutes asked for', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await newLiveExam(page, `${LIVE} short`);

  await page.getByRole('radio', {name: 'Choose my own'}).click();
  for (const [name, count] of [
    [/^Q1 · /, 1],
    [/^Q5 · /, 3],
    [/^Time allowed/, 90],
  ] as const) {
    await page.getByLabel(name).first().fill(String(count));
    await page.getByLabel(name).first().press('Tab');
  }
  await expect(page.getByText('10 marks · 4 questions · 90 min')).toBeVisible();
  await page.getByRole('button', {name: 'Generate paper'}).click();
  await expect(page.getByRole('button', {name: 'Generate again'})).toBeVisible();

  const paper = await db().paper.findFirstOrThrow({
    where: {title: `${LIVE} short`},
    include: {items: true},
  });
  expect([paper.totalMarks, paper.durationMin]).toEqual([10, 90]);
  expect(paper.items.map((item) => item.section).sort()).toEqual(['Q1', 'Q5', 'Q5', 'Q5']);
});

test('a paper a student has sat cannot be deleted', async ({page}) => {
  const paper = await db().paper.findFirstOrThrow({where: {title: PRACTICE}});
  const student = await db().user.findUniqueOrThrow({where: {loginId: DEMO.science.loginId}});
  await db().attempt.create({
    data: {userId: student.id, paperId: paper.id, status: 'SUBMITTED', shuffleSeed: 7},
  });

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/papers?course=SCI');
  const remove = await menuItem(page, /^Delete/);
  await expect(remove).toBeDisabled();

  // The server refuses too, whatever a page sends.
  const faculty = await db().user.findUniqueOrThrow({where: {loginId: DEMO.faculty.loginId}});
  await expect(deletePaper(faculty.id, paper.id)).rejects.toThrow('Unpublish it instead');
});
