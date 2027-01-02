import {type Page, expect, test} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';
import {
  BAD_CONCEPT_PROBLEM,
  BAD_MCQ2_PROBLEM,
  BAD_ROW_NUMBER,
  CHAPTER_NAME,
  E2E_PREFIX,
  GOOD_COUNT,
  XLSX_MIME,
  questionsXlsx,
} from './helpers/question-file';

/**
 * M5 — the question bank (spec §12.3, §13.2).
 *
 * The run is the one a teacher actually walks: download the template, upload a
 * workbook with a couple of mistakes in it, see the mistakes named by row,
 * import the rest straight into the bank (D-171), and watch the chapter's
 * coverage move. Then edit one question and see the student's view of it change as you
 * type.
 *
 * Each step waits on what it produced rather than on a button settling: the
 * review heading, the "in the question bank" line, the status pill. A spec that
 * waits on a control is a spec that passes when the control is wrong.
 */

test.describe.configure({mode: 'serial'});

/**
 * Removes everything this spec has ever written, not just this run's.
 *
 * A run that died before its own cleanup would leave the bodies behind, and
 * the next run's import would refuse them as duplicates of themselves.
 *
 * These questions are PUBLISHED by the time the spec ends, which means any
 * other spec that generates a paper can draw them — and then the delete hits
 * a foreign key and this cleanup fails, taking the spec with it. So the
 * papers holding them go first: a paper containing a question whose body
 * starts with this prefix is a test artefact by definition.
 */
async function cleanUp(): Promise<void> {
  const mine = await db().question.findMany({
    where: {body: {startsWith: E2E_PREFIX}},
    select: {id: true},
  });
  const ids = mine.map((question) => question.id);

  if (ids.length > 0) {
    const papers = await db().paperItem.findMany({
      where: {questionId: {in: ids}},
      select: {paperId: true},
      distinct: ['paperId'],
    });
    const paperIds = papers.map((item) => item.paperId);

    if (paperIds.length > 0) {
      const attempts = await db().attempt.findMany({
        where: {paperId: {in: paperIds}},
        select: {id: true},
      });
      const attemptIds = attempts.map((attempt) => attempt.id);

      await db().integrityEvent.deleteMany({where: {attemptId: {in: attemptIds}}});
      await db().response.deleteMany({where: {attemptId: {in: attemptIds}}});
      await db().attempt.deleteMany({where: {id: {in: attemptIds}}});
      await db().paperItem.deleteMany({where: {paperId: {in: paperIds}}});
      await db().paper.deleteMany({where: {id: {in: paperIds}}});
    }

    await db().response.deleteMany({where: {questionId: {in: ids}}});
  }

  await db().question.deleteMany({where: {body: {startsWith: E2E_PREFIX}}});
}

/**
 * The chapter's "Approved" and "Waiting" numbers, read off the coverage card.
 *
 * Scoped to the coverage table by its own first column: chapter 1 is called
 * "Advanced Web Designing" in both streams and the question rows name their
 * chapter too, so a page-wide row lookup reads whatever sorts first.
 */
async function coverageFor(page: Page): Promise<{pending: number; percent: number}> {
  // The coverage card folds away once every chapter clears 60%; open it.
  // A click before hydration does nothing, so click until it reads open.
  const trigger = page.getByRole('button', {name: /What a paper could be built from/});
  await expect(async () => {
    if ((await trigger.getAttribute('aria-expanded')) === 'false') await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true', {timeout: 2_000});
  }).toPass({timeout: 30_000});

  const table = page
    .getByRole('table')
    .filter({has: page.getByRole('columnheader', {name: 'Chapter', exact: true})});
  const cells = table.getByRole('row').filter({hasText: CHAPTER_NAME}).getByRole('cell');
  const percent = await cells.nth(2).innerText();
  const pending = await cells.nth(3).innerText();
  return {
    pending: Number(pending.replace(/\D/g, '') || '0'),
    percent: Number(percent.replace(/\D/g, '') || '0'),
  };
}

/** Uploads the fixture workbook and lands on the review screen. */
async function uploadFixture(page: Page): Promise<void> {
  await page.getByRole('button', {name: 'Upload questions'}).click();
  await page.locator('input[type=file][accept*=".xlsx"]').setInputFiles({
    name: 'question-bank.xlsx',
    mimeType: XLSX_MIME,
    buffer: await questionsXlsx(),
  });
  await page.getByRole('button', {name: 'Check the rows'}).click();

  await expect(page).toHaveURL(/\/f\/questions\?.*import=/);
  await expect(page.getByRole('heading', {name: /^Reviewing /})).toBeVisible();
}

test('a workbook goes into the bank, the bad rows stay behind, and a teacher can take one out again', async ({
  page,
}) => {
  // An upload, a confirm and three table loads. Against a cold `next dev` the
  // compiles alone can eat the default budget before the first assertion.
  test.slow();

  await cleanUp();

  try {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    // Every row of the fixture is Science, and chapter 1 carries the same name
    // in both streams, so the stream is named rather than left to the default.
    await page.goto('/f/questions?stream=SCI');
    await expect(page.getByRole('heading', {name: 'Question bank'})).toBeVisible();

    // --- The template really is served -------------------------------------
    const template = await page.request.get('/api/templates/questions');
    expect(template.status()).toBe(200);
    expect(template.headers()['content-type']).toContain('spreadsheetml');

    const before = await coverageFor(page);

    // --- Upload and review -------------------------------------------------
    await uploadFixture(page);

    await expect(page.getByText('Ready to import')).toBeVisible();
    await expect(page.getByText(BAD_MCQ2_PROBLEM)).toBeVisible();
    await expect(page.getByText(BAD_CONCEPT_PROBLEM)).toBeVisible();

    // Each problem against the row Excel shows, on the sheet it is on.
    const badMcq2 = page.getByRole('row').filter({hasText: BAD_MCQ2_PROBLEM});
    await expect(badMcq2.getByRole('cell', {name: 'Q4_MCQ2', exact: true})).toBeVisible();
    await expect(
      badMcq2.getByRole('cell', {name: String(BAD_ROW_NUMBER), exact: true}),
    ).toBeVisible();

    // --- Import ------------------------------------------------------------
    await page.getByRole('button', {name: `Skip 2 rows and import ${GOOD_COUNT}`}).click();
    await expect(page.getByText(`${GOOD_COUNT} questions are in the question bank`)).toBeVisible();

    const drafts = await db().question.findMany({
      where: {body: {startsWith: E2E_PREFIX}},
      select: {type: true, status: true, marks: true},
    });
    expect(drafts).toHaveLength(GOOD_COUNT);
    expect(drafts.every((question) => question.status === 'PUBLISHED')).toBe(true);

    // Marks come from the blueprint, never from the file (spec §0.3).
    const marks = Object.fromEntries(drafts.map((question) => [question.type, question.marks]));
    expect(marks).toMatchObject({FIB: 1, MCQ2: 2, MCQ3: 3, MATCH: 1, SHORT: 2, CODE: 5});

    // --- Usable at once ----------------------------------------------------
    await page.goto('/f/questions?stream=SCI');
    const added = await coverageFor(page);
    expect(added.pending).toBe(before.pending);
    expect(added.percent).toBeGreaterThanOrEqual(before.percent);

    // --- Out of the bank and back ------------------------------------------
    await db().question.updateMany({
      where: {body: {startsWith: E2E_PREFIX}},
      data: {status: 'DRAFT'},
    });
    await page.goto('/f/questions?stream=SCI&status=DRAFT');
    const waiting = await coverageFor(page);
    expect(waiting.pending).toBe(before.pending + GOOD_COUNT);

    // --- Approve -----------------------------------------------------------
    const mine = page.getByRole('row').filter({hasText: E2E_PREFIX});
    await expect(mine).toHaveCount(GOOD_COUNT);
    for (let index = 0; index < GOOD_COUNT; index += 1) {
      await mine.nth(index).getByRole('checkbox').check();
    }
    // The toolbar, not the live region Astryx announces the same words into.
    const toolbar = page.getByRole('toolbar');
    await expect(toolbar.getByText(`${GOOD_COUNT} selected`)).toBeVisible();

    await toolbar.getByRole('button', {name: 'Approve'}).click();
    await expect(toolbar).toHaveCount(0);

    await expect
      .poll(async () =>
        db().question.count({where: {body: {startsWith: E2E_PREFIX}, status: 'PUBLISHED'}}),
      )
      .toBe(GOOD_COUNT);

    await page.goto('/f/questions?stream=SCI');
    const after = await coverageFor(page);
    expect(after.pending).toBe(before.pending);
    expect(after.percent).toBeGreaterThanOrEqual(before.percent);
  } finally {
    await cleanUp();
  }
});

test('the editor changes a Q4, and the student’s view of it changes with it', async ({page}) => {
  test.slow();

  await cleanUp();

  try {
    // One question to edit, written through the same path the import uses.
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto('/f/questions?stream=SCI');
    await uploadFixture(page);
    await page.getByRole('button', {name: `Skip 2 rows and import ${GOOD_COUNT}`}).click();
    await expect(page.getByText(`${GOOD_COUNT} questions are in the question bank`)).toBeVisible();

    await page.goto('/f/questions?stream=SCI&type=MCQ2');
    // The question text is the row's way into the editor.
    await page
      .getByRole('row')
      .filter({hasText: 'Which two attributes belong to the video tag'})
      .getByRole('button', {name: /Which two attributes belong to the video tag/})
      .click();

    await expect(page.getByRole('heading', {name: 'Edit question'})).toBeVisible();

    // The preview is the student's screen: five options, two of them ticked.
    await expect(page.getByText('Select exactly 2 options')).toBeVisible();
    await expect(page.getByRole('checkbox', {name: 'A. controls'})).toBeChecked();
    await expect(page.getByRole('checkbox', {name: 'B. autoplay'})).toBeChecked();
    await expect(page.getByRole('checkbox', {name: 'C. align'})).not.toBeChecked();

    // Move the key, and the preview follows before anything is saved.
    await page.getByRole('textbox', {name: 'Correct options'}).fill('A,C');
    await expect(page.getByRole('checkbox', {name: 'B. autoplay'})).not.toBeChecked();
    await expect(page.getByRole('checkbox', {name: 'C. align'})).toBeChecked();

    // Change an option's text, and the preview says the new words.
    await page
      .getByRole('textbox', {name: 'Options', exact: true})
      .fill('controls\nautoplay\nposter\nbgcolor\ncellpadding');
    await expect(page.getByRole('checkbox', {name: 'C. poster'})).toBeChecked();

    await page.getByRole('button', {name: 'Save question'}).click();
    await expect(page.getByRole('heading', {name: 'Edit question'})).toHaveCount(0);

    await expect
      .poll(async () => {
        const saved = await db().question.findFirst({
          where: {body: {startsWith: E2E_PREFIX}, type: 'MCQ2'},
        });
        return saved?.options;
      })
      .toEqual(['controls', 'autoplay', 'poster', 'bgcolor', 'cellpadding']);

    const saved = await db().question.findFirst({
      where: {body: {startsWith: E2E_PREFIX}, type: 'MCQ2'},
    });
    expect(saved?.answerKey).toEqual([0, 2]);
    // A changed key has to be approved again; marks still come from the blueprint.
    expect(saved?.status).toBe('IN_REVIEW');
    expect(saved?.marks).toBe(2);
  } finally {
    await cleanUp();
  }
});
