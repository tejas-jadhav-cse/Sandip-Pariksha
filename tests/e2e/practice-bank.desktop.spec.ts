import ExcelJS from 'exceljs';
import {expect, test} from '@playwright/test';
import {SHEETS_IN_ORDER} from '../../lib/questions/definition';
import {DEMO, db, signIn, signOut} from './helpers/auth';
import {XLSX_MIME} from './helpers/question-file';

/**
 * Question bank → student Practice, end to end (D-125).
 *
 * A chapter of its own, so the counts and the session can only be made of
 * what this test uploads: a teacher uploads twelve true-or-false questions,
 * approves them, and the Practice card that said "No questions yet" now says
 * "12 questions"; a 10-question session is ten of exactly those.
 */

test.describe.configure({mode: 'serial'});

const PREFIX = '[E2E-PRACTICE]';
const CHAPTER = {number: 9, name: 'Probe practice chapter'};
const COUNT = 12;
let conceptCode = '';

async function cleanUp(): Promise<void> {
  await db().question.deleteMany({where: {body: {startsWith: PREFIX}}});
  const chapters = await db().chapter.findMany({
    where: {name: CHAPTER.name},
    select: {id: true},
  });
  await db().practiceSession.deleteMany({
    where: {chapterId: {in: chapters.map((chapter) => chapter.id)}},
  });
  await db().chapter.deleteMany({where: {id: {in: chapters.map((chapter) => chapter.id)}}});
}

async function workbook(): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Read me').addRow(['One sheet per question type.']);
  const definition = SHEETS_IN_ORDER.find((sheet) => sheet.type === 'TF')!;
  const sheet = book.addWorksheet(definition.sheetName);
  sheet.addRow(definition.columns.map((column) => column.header));
  for (let index = 1; index <= COUNT; index += 1) {
    const row: Record<string, string> = {
      conceptCode,
      body: `${PREFIX} Statement number ${index} about the probe chapter.`,
      answer: index % 2 === 0 ? 'True' : 'False',
    };
    sheet.addRow(definition.columns.map((column) => row[column.key] ?? ''));
  }
  return Buffer.from((await book.xlsx.writeBuffer()) as ArrayBuffer);
}

test.beforeAll(async () => {
  await cleanUp();
  const subject = await db().subject.findFirstOrThrow({
    where: {course: {code: 'SCI'}, archived: false},
    orderBy: [{order: 'asc'}, {createdAt: 'asc'}],
  });
  const sci1 = await db().chapter.findFirstOrThrow({
    where: {subjectId: subject.id, number: 1, version: {status: 'ACTIVE'}},
  });
  const chapter = await db().chapter.create({
    data: {
      versionId: sci1.versionId,
      streamId: sci1.streamId,
      subjectId: subject.id,
      number: CHAPTER.number,
      code: `SCI-${CHAPTER.number}`,
      name: CHAPTER.name,
    },
  });
  const topic = await db().topic.create({
    data: {versionId: sci1.versionId, chapterId: chapter.id, number: '9.1', name: 'Probe topic'},
  });
  conceptCode = 'SCI-9.1.1';
  await db().concept.create({
    data: {
      versionId: sci1.versionId,
      topicId: topic.id,
      number: '9.1.1',
      code: conceptCode,
      name: 'Probe concept',
    },
  });
});

test.afterAll(cleanUp);

test('uploaded, approved questions reach Practice, and a 10-question session uses them', async ({
  page,
}) => {
  test.slow();

  // --- Before: the chapter is there, with nothing to practise ---------------
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/practice');
  const card = page.getByTestId('practice-card').filter({hasText: CHAPTER.name});
  await expect(card).toContainText('No questions yet');
  // Said where the Start button would be, not behind a disabled button.
  await expect(card.getByRole('link', {name: 'Start'})).toHaveCount(0);
  await expect(card.getByRole('button', {name: 'Start'})).toHaveCount(0);
  await signOut(page);

  // --- Upload and approve ---------------------------------------------------
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/questions?course=SCI');
  await page.getByRole('button', {name: 'Upload questions'}).click();
  await page.locator('input[type=file][accept*=".xlsx"]').setInputFiles({
    name: 'practice.xlsx',
    mimeType: XLSX_MIME,
    buffer: await workbook(),
  });
  await page.getByRole('button', {name: 'Check the rows'}).click();
  await expect(page.getByRole('heading', {name: /^Reviewing /})).toBeVisible();
  await page.getByRole('button', {name: `Import ${COUNT} questions`}).click();
  await expect(page.getByText(`${COUNT} questions imported as drafts`)).toBeVisible();

  await page.goto(`/f/questions?course=SCI&status=DRAFT&type=TF`);
  const mine = page.getByRole('row').filter({hasText: PREFIX});
  await expect(mine).toHaveCount(COUNT);
  for (let index = 0; index < COUNT; index += 1) {
    await mine.nth(index).getByRole('checkbox').check();
  }
  const toolbar = page.getByRole('toolbar');
  await toolbar.getByRole('button', {name: 'Approve'}).click();
  await expect
    .poll(() => db().question.count({where: {body: {startsWith: PREFIX}, status: 'PUBLISHED'}}))
    .toBe(COUNT);
  await signOut(page);

  // --- After: the count, the sizes, and a session of exactly those ----------
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/practice');
  await expect(card).toContainText(`${COUNT} questions`);
  // 10, 20 and 30, capped at twelve: 10 and 12.
  const sizes = card.getByRole('radiogroup', {name: 'Questions in this session'});
  await expect(sizes.getByRole('radio')).toHaveText(['10', '12']);
  await expect(sizes.getByRole('radio', {name: '10'})).toBeChecked();

  await card.getByRole('link', {name: 'Start'}).click();
  await page.waitForURL(/\/s\/practice\/session\?chapter=SCI-9&count=10/);
  await expect(page.getByText(/^Question 1 of 10 · /)).toBeVisible();

  // Every question shown is one of the twelve: the page carries the batch.
  const bodies = await db().question.findMany({
    where: {body: {startsWith: PREFIX}},
    select: {body: true},
  });
  for (let index = 1; index <= 10; index += 1) {
    const shown = await page
      .getByRole('main')
      .getByText(/^\[E2E-PRACTICE\] Statement number \d+/)
      .innerText();
    expect(bodies.map((question) => question.body)).toContain(shown.trim());
    if (index < 10) {
      await page
        .getByRole('main')
        .getByRole('radiogroup', {name: 'Your answer'})
        .getByRole('radio')
        .first()
        .click();
      await page.getByRole('button', {name: 'Check answer'}).click();
      await page.getByRole('button', {name: 'Next question'}).click();
      await expect(page.getByText(new RegExp(`^Question ${index + 1} of 10 · `))).toBeVisible();
    }
  }
});
