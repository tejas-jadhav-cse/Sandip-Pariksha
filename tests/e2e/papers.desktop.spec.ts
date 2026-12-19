import {expect, test, type Page} from '@playwright/test';
import {DEMO, db, signIn, signOut} from './helpers/auth';
import {PAPER_QUESTIONS, paperXlsx, tinyPdf} from './helpers/paper-file';
import {XLSX_MIME} from './helpers/question-file';
import {deletePaper} from '../../lib/papers/service';

/**
 * Faculty Papers (D-126): upload a model paper and a PYQ, catch a row in the
 * wrong section, publish and unpublish, and refuse to delete a paper a
 * student has sat.
 */

test.describe.configure({mode: 'serial'});

const PREFIX = '[E2E-PAPERS]';
const MODEL = `${PREFIX} Model paper 1`;
const PYQ = `${PREFIX} March board paper`;

async function cleanUp(): Promise<void> {
  const papers = await db().paper.findMany({
    where: {title: {startsWith: PREFIX}},
    select: {id: true},
  });
  const ids = papers.map((paper) => paper.id);
  await db().attempt.deleteMany({where: {paperId: {in: ids}}});
  await db().paper.deleteMany({where: {id: {in: ids}}});
  await db().question.deleteMany({where: {body: {startsWith: PREFIX}}});
}

test.beforeAll(cleanUp);
test.afterAll(cleanUp);

async function openUpload(page: Page): Promise<void> {
  await page.goto('/f/papers?course=SCI');
  await expect(page.getByRole('heading', {name: 'Papers', level: 1})).toBeVisible();
  await page.getByRole('button', {name: 'Upload a paper'}).click();
  await expect(page.getByTestId('paper-upload')).toBeVisible();
}

async function fillAndCheck(
  page: Page,
  input: {title: string; tag: string; pyqYear?: string; wrongSection?: boolean; pdf?: boolean},
): Promise<void> {
  const dialog = page.getByTestId('paper-upload');
  if (input.pyqYear) {
    await dialog.getByRole('radio', {name: 'PYQ'}).click();
    await dialog.getByRole('textbox', {name: 'Year'}).fill(input.pyqYear);
  }
  await dialog.getByRole('textbox', {name: 'Title'}).fill(input.title);
  await dialog.locator('input[type=file][accept=".xlsx"]').setInputFiles({
    name: 'paper.xlsx',
    mimeType: XLSX_MIME,
    buffer: await paperXlsx(`${PREFIX} ${input.tag}`, {
      wrongSection: input.wrongSection,
    }),
  });
  if (input.pdf) {
    await dialog.locator('input[type=file][accept=".pdf"]').setInputFiles({
      name: 'original.pdf',
      mimeType: 'application/pdf',
      buffer: tinyPdf(),
    });
  }
  await dialog.getByRole('button', {name: 'Check the file'}).click();
  await expect(dialog.getByTestId('paper-review')).toBeVisible();
}

test('a model paper and a PYQ upload, with marks from the blueprint', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);

  // Model paper, into Practice (the default).
  await openUpload(page);
  await fillAndCheck(page, {title: MODEL, tag: 'model'});
  const dialog = page.getByTestId('paper-upload');
  await expect(dialog).toContainText(`Ready: ${PAPER_QUESTIONS} questions, 80 marks`);
  await dialog.getByRole('button', {name: 'Create paper'}).click();
  await expect(page.getByText(`${MODEL} was created as a draft`).first()).toBeVisible();

  const row = page.getByRole('row').filter({hasText: MODEL});
  await expect(row.getByText('Model paper', {exact: true})).toBeVisible();
  await expect(row.getByText('Draft', {exact: true})).toBeVisible();

  // PYQ with its year and the original PDF, kept out of Practice.
  await openUpload(page);
  await fillAndCheck(page, {title: PYQ, tag: 'pyq', pyqYear: 'March 2023', pdf: true});
  await dialog.getByRole('switch', {name: 'Also use these questions in Practice?'}).click();
  await dialog.getByRole('button', {name: 'Create paper'}).click();
  await expect(page.getByText(`${PYQ} was created as a draft`).first()).toBeVisible();
  await expect(page.getByRole('row').filter({hasText: PYQ}).getByText('PYQ 2023')).toBeVisible();

  // Marks are the blueprint's, never the file's; questions are in the bank.
  const model = await db().paper.findFirstOrThrow({
    where: {title: MODEL},
    include: {items: {include: {question: true}}},
  });
  expect(model.totalMarks).toBe(80);
  expect(model.items).toHaveLength(PAPER_QUESTIONS);
  const marks = Object.fromEntries(model.items.map((item) => [item.section, item.question.marks]));
  expect(marks).toMatchObject({Q1: 1, Q2: 1, Q3: 1, Q4: 2, Q5: 3, Q6: 1, Q7: 2, Q8A: 5, Q8B: 5});
  expect(model.items.every((item) => item.question.source === 'MODEL_PAPER')).toBe(true);
  expect(model.items.every((item) => item.question.inPractice)).toBe(true);

  const pyq = await db().paper.findFirstOrThrow({
    where: {title: PYQ},
    include: {items: {include: {question: true}}},
  });
  expect(pyq.pdfKey).not.toBeNull();
  expect(pyq.items.every((item) => item.question.pyqYear === 'March 2023')).toBe(true);
  expect(pyq.items.every((item) => item.question.source === 'PYQ')).toBe(true);
  expect(pyq.items.every((item) => !item.question.inPractice)).toBe(true);
});

test('a row in the wrong section is refused, and nothing is created', async ({page}) => {
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await openUpload(page);
  await fillAndCheck(page, {title: `${PREFIX} Wrong`, tag: 'wrong', wrongSection: true});
  const dialog = page.getByTestId('paper-upload');
  await expect(dialog).toContainText('This file does not make the paper yet');
  await expect(dialog).toContainText(
    'Section Q3 holds one-correct multiple choice questions; this row is on the Q2_TF sheet',
  );
  await expect(dialog).toContainText('Q2 has 9 questions; the paper needs 10');
  await expect(dialog.getByRole('button', {name: 'Create paper'})).toBeDisabled();
  expect(await db().paper.count({where: {title: `${PREFIX} Wrong`}})).toBe(0);
});

test('publish shows a paper to students with its badge; unpublish hides it', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/papers?course=SCI');
  for (const title of [MODEL, PYQ]) {
    // Publish sits in the row's MoreMenu; Preview is the one action in sight.
    await page
      .getByRole('row')
      .filter({hasText: title})
      .getByRole('button', {name: `More actions for ${title}`})
      .click();
    await page.getByRole('menuitem', {name: 'Publish'}).click();
    await expect(page.getByText(`${title} is published`).first()).toBeVisible();
  }
  await signOut(page);

  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/tests?tab=papers');
  const modelCard = page.getByTestId('paper-card').filter({hasText: MODEL});
  await expect(page.getByText(MODEL)).toBeVisible();
  await expect(page.getByText(PYQ)).toBeVisible();
  await expect(modelCard.getByText('Model paper', {exact: true})).toBeVisible();
  const pyqCard = page.getByTestId('paper-card').filter({hasText: PYQ});
  await expect(pyqCard.getByText('PYQ 2023', {exact: true})).toBeVisible();
  await expect(pyqCard.getByRole('link', {name: 'Original PDF'})).toBeVisible();
  await signOut(page);

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/papers?course=SCI');
  await page
    .getByRole('row')
    .filter({hasText: MODEL})
    .getByRole('button', {name: `More actions for ${MODEL}`})
    .click();
  await page.getByRole('menuitem', {name: 'Unpublish'}).click();
  // It takes the paper away from students, so it asks first.
  await page.getByRole('alertdialog').getByRole('button', {name: 'Unpublish'}).click();
  await expect(page.getByText(`${MODEL} is hidden from students again`).first()).toBeVisible();
  await signOut(page);

  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/tests?tab=papers');
  await expect(page.getByText(PYQ)).toBeVisible();
  await expect(page.getByText(MODEL)).toHaveCount(0);
});

test('a paper a student has sat cannot be deleted; one nobody sat can', async ({page}) => {
  const pyq = await db().paper.findFirstOrThrow({where: {title: PYQ}});
  const student = await db().user.findUniqueOrThrow({where: {loginId: DEMO.science.loginId}});
  await db().attempt.create({
    data: {userId: student.id, paperId: pyq.id, status: 'SUBMITTED', shuffleSeed: 7},
  });

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/papers?course=SCI');
  const pyqRow = page.getByRole('row').filter({hasText: PYQ});
  await expect(pyqRow.getByRole('cell').nth(5)).toHaveText('1');
  // A click before hydration opens nothing; open until the item shows.
  const remove = page.getByRole('menuitem', {name: /^Delete/}).filter({visible: true});
  await expect(async () => {
    await pyqRow.getByRole('button', {name: `More actions for ${PYQ}`}).click();
    await expect(remove).toBeVisible({timeout: 2_000});
  }).toPass({timeout: 30_000});
  await expect(remove).toBeDisabled();
  await page.keyboard.press('Escape');

  // The server refuses too, whatever a page sends.
  const faculty = await db().user.findUniqueOrThrow({where: {loginId: DEMO.faculty.loginId}});
  await expect(deletePaper(faculty.id, pyq.id)).rejects.toThrow('Unpublish it instead');
  expect(await db().paper.count({where: {id: pyq.id}})).toBe(1);

  // The model paper nobody sat goes; its questions stay in the bank.
  const modelRow = page.getByRole('row').filter({hasText: MODEL});
  await modelRow.getByRole('button', {name: `More actions for ${MODEL}`}).click();
  await page.getByRole('menuitem', {name: /^Delete/}).click();
  await page.getByRole('alertdialog').getByRole('button', {name: 'Delete'}).click();
  await expect(page.getByText(`${MODEL} was deleted.`).first()).toBeVisible();
  expect(await db().paper.count({where: {title: MODEL}})).toBe(0);
  expect(await db().question.count({where: {body: {startsWith: `${PREFIX} model Q1.1 `}}})).toBe(1);
});
