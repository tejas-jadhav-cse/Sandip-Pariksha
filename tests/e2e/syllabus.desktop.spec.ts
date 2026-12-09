import {expect, test} from '@playwright/test';
import {DEMO, db, signIn, signInSuperAdmin, signOut, submit} from './helpers/auth';
import {SYLLABUS_COUNTS, STRAY_CONCEPT_NO, XLSX_MIME, syllabusXlsx} from './helpers/syllabus-file';

/**
 * M4 — the syllabus itself (spec §12.4, §13.1).
 *
 * The run is one chain: a spreadsheet becomes a draft version, the draft
 * becomes the live syllabus, and a standard that is switched off still says
 * "Coming soon" even once it has a syllabus to show. That last step is the
 * point of the visibility switch — without it, activating a version would be
 * the same thing as launching a standard.
 */

test.describe.configure({mode: 'serial'});

const LABEL_PREFIX = 'E2E-';

/**
 * Removes every version this spec has ever created, not just this run's.
 *
 * A concept code is unique across the whole database, so a run that died
 * before its own cleanup would block the next one. Clearing by prefix on the
 * way in makes the spec repeatable from any state.
 */
async function cleanUp(): Promise<void> {
  const versions = await db().syllabusVersion.findMany({
    where: {label: {startsWith: LABEL_PREFIX}},
    select: {id: true},
  });
  const ids = versions.map((version) => version.id);
  if (ids.length === 0) return;

  await db().contentItem.deleteMany({
    where: {
      OR: [{chapter: {versionId: {in: ids}}}, {concept: {versionId: {in: ids}}}],
    },
  });
  await db().concept.deleteMany({where: {versionId: {in: ids}}});
  await db().topic.deleteMany({where: {versionId: {in: ids}}});
  await db().blueprint.deleteMany({where: {versionId: {in: ids}}});
  await db().chapter.deleteMany({where: {versionId: {in: ids}}});
  await db().syllabusVersion.deleteMany({where: {id: {in: ids}}});
}

test('a syllabus file becomes a draft version, then the live one', async ({page}) => {
  // Four routes, two sign-ins and an upload. Against a cold `next dev` the
  // compiles alone can eat the default budget before the first assertion.
  test.slow();

  await cleanUp();
  const label = `${LABEL_PREFIX}${Date.now().toString().slice(-6)}`;

  try {
    await signInSuperAdmin(page);
    await page.goto('/sa/syllabus');
    await expect(page.getByRole('heading', {name: 'Syllabus and blueprints'})).toBeVisible();

    // --- Upload and review -------------------------------------------------
    await page.getByRole('button', {name: 'Import syllabus file'}).click();
    await page.locator('input[type=file]').setInputFiles({
      name: 'std11-syllabus.xlsx',
      mimeType: XLSX_MIME,
      buffer: await syllabusXlsx(),
    });
    await submit(page, page.getByRole('button', {name: 'Check the rows'}));
    await expect(page).toHaveURL(/\/sa\/syllabus\?import=/);

    const review = page.getByRole('heading', {name: /^Review ·/});
    await expect(review).toBeVisible();

    // The chapters the file describes, and the one row that cannot be placed.
    await expect(page.getByText('Test Chapter Seven')).toBeVisible();
    await expect(page.getByText('Test Chapter Eight')).toBeVisible();
    await expect(
      page.getByText(new RegExp(`Concept no .${STRAY_CONCEPT_NO}. is not inside topic 8\\.1`)),
    ).toBeVisible();

    // --- Create the draft --------------------------------------------------
    await page.getByRole('textbox', {name: 'Version label'}).fill(label);
    await submit(
      page,
      page.getByRole('button', {name: `Create draft with ${SYLLABUS_COUNTS.concepts} concepts`}),
    );
    await expect(page.getByText(new RegExp(`Draft .${label}. created`))).toBeVisible();

    const draft = await db().syllabusVersion.findFirst({
      where: {label},
      include: {standard: true, _count: {select: {chapters: true, topics: true, concepts: true}}},
    });
    expect(draft?.status).toBe('DRAFT');
    expect(draft?.standard.number).toBe(11);
    expect(draft?._count.chapters).toBe(SYLLABUS_COUNTS.chapters);
    expect(draft?._count.concepts).toBe(SYLLABUS_COUNTS.concepts);

    // Codes are built from the stream and the numbers, never typed (spec §13.1).
    const concept = await db().concept.findFirst({
      where: {code: 'XI_COMMON-7.1.1', versionId: draft?.id},
    });
    expect(concept?.name).toBe('First concept');
    expect(concept?.summary).toBe('A short summary of the first concept.');

    // --- Activate ----------------------------------------------------------
    const row = page.getByRole('row', {name: new RegExp(label)});
    await expect(row).toBeVisible();
    await expect(row.getByText('Draft')).toBeVisible();

    await row.getByRole('button', {name: 'Activate'}).click();
    await expect(page.getByText('Make this the live syllabus?')).toBeVisible();
    await submit(page, page.getByRole('button', {name: 'Activate', exact: true}).last());

    await expect(row.getByText('Active')).toBeVisible();
    expect((await db().syllabusVersion.findFirst({where: {label}}))?.status).toBe('ACTIVE');

    // --- …and Std 11 is still not open ------------------------------------
    // The syllabus is live; the standard is not. A student should see the
    // notice, not a tree their teachers have not finished loading.
    await signOut(page);
    await signIn(page, DEMO.eleventh.loginId, DEMO.eleventh.password);
    await page.goto('/s/syllabus');
    await expect(page.getByRole('heading', {name: 'Coming soon'})).toBeVisible();
    await expect(page.getByText('Test Chapter Seven')).toHaveCount(0);
  } finally {
    await cleanUp();
  }
});

test('the blueprint editor adds up while you type', async ({page}) => {
  await signInSuperAdmin(page);
  await page.goto('/sa/syllabus');

  const heading = page.getByRole('heading', {name: /^Blueprint ·/});
  await expect(heading).toBeVisible();
  await expect(page.getByText('Total 80 ✓')).toBeVisible();

  // One mark more than the board gives chapter 1, and the pill says so at once.
  const cell = page.getByRole('spinbutton', {name: 'Advanced Web Designing, Q1 marks'});
  const before = Number(await cell.inputValue());
  await cell.fill(String(before + 1));

  await expect(page.getByText(`Total ${81}, not 80`)).toBeVisible();
  await expect(page.getByRole('button', {name: 'Save blueprint'})).toBeDisabled();

  await page.getByRole('button', {name: 'Undo changes'}).click();
  await expect(page.getByText('Total 80 ✓')).toBeVisible();
  await expect(cell).toHaveValue(String(before));
});
