import {readFile} from 'node:fs/promises';
import {type Page, expect, test} from '@playwright/test';
import {DEMO, db, signIn, signOut, submit} from './helpers/auth';
import {passwordForPrn, pdfTextItems} from './helpers/pdf';
import {studentFileRows, toCsv, toXlsx} from './helpers/student-file';

/**
 * M3 — importing a class, issuing passwords, printing slips (spec §13.5–§13.6).
 *
 * The whole chain is one assertion in the end: a file the department exported
 * turns into students who can sign in with the slip a teacher printed. Each
 * run uses its own PRN prefix and cleans up after itself, so the suite can run
 * twice in a row against the same database.
 */

test.describe.configure({mode: 'serial'});

interface Fixture {
  prefix: string;
  goodPrns: string[];
  batchName: string;
  file: {name: string; mimeType: string; buffer: Buffer};
}

async function fixture(format: 'csv' | 'xlsx'): Promise<Fixture> {
  // Short enough to stay a plausible PRN, unique enough for a repeat run.
  const prefix = `E2E${format === 'csv' ? 'C' : 'X'}${Date.now().toString().slice(-7)}`;
  const rows = studentFileRows(prefix);

  return {
    prefix,
    goodPrns: rows.goodPrns,
    batchName: rows.batchName,
    file:
      format === 'csv'
        ? {name: '12_Science_2026-27.csv', mimeType: 'text/csv', buffer: toCsv(rows)}
        : {
            name: '12_Science_2026-27.xlsx',
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            buffer: await toXlsx(rows),
          },
  };
}

async function cleanUp(prefix: string, batchName: string): Promise<void> {
  const users = await db().user.findMany({
    where: {loginId: {startsWith: prefix}},
    select: {id: true},
  });
  const ids = users.map((user) => user.id);

  await db().batchStudent.deleteMany({where: {studentId: {in: ids}}});
  await db().studentProfile.deleteMany({where: {userId: {in: ids}}});
  await db().user.deleteMany({where: {id: {in: ids}}});
  await db().batch.deleteMany({where: {name: batchName}});
}

/** Uploads the file and waits for the preview the upload produces. */
async function upload(page: Page, file: Fixture['file']): Promise<void> {
  await page.getByRole('button', {name: 'Import CSV or Excel'}).click();
  await page.locator('input[type=file]').setInputFiles(file);
  await submit(page, page.getByRole('button', {name: 'Check the rows'}));
  await expect(page).toHaveURL(/\/f\/students\?import=/);
}

for (const format of ['csv', 'xlsx'] as const) {
  test(`a ${format} class list imports, skipping the rows that cannot work`, async ({page}) => {
    // Eighteen Argon2id hashes, a PDF of slips, and three sign-ins on top. The
    // hashing is deliberately slow, and on a dev server shared with the other
    // worker the last sign-in has run out the default budget before now.
    test.slow();

    const {prefix, goodPrns, batchName, file} = await fixture(format);

    try {
      await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
      await page.goto('/f/students');

      await upload(page, file);

      // Step 2 — the counts and the rows a teacher has to go and fix.
      await expect(page.getByText('rows in file')).toBeVisible();
      await expect(page.getByText('PRN is missing')).toBeVisible();
      await expect(page.getByText(/Stream is .Arts./)).toBeVisible();

      // Step 3 — nothing has been created until this is pressed. Eighteen
      // Argon2id hashes is a minute's work by design, not a stall.
      // Waited on by its outcome rather than by the button settling. Creating
      // eighteen accounts hashes eighteen passwords with Argon2id — slow on
      // purpose, and slower again when a second import follows the first —
      // and then revalidates a student list that has just grown. The button
      // can stay disabled well past that; what matters is that the students
      // exist, which is what the next lines check.
      await page.getByRole('button', {name: 'Skip 2 rows and import 18'}).click();
      await expect(page.getByText('18 students created')).toBeVisible({timeout: 180_000});

      const created = await db().studentProfile.count({where: {prn: {startsWith: prefix}}});
      expect(created).toBe(18);

      // The batch named in the file was created, and the students are in it —
      // by user id, which is what BatchStudent actually keys on.
      const batch = await db().batch.findFirst({where: {name: batchName}});
      expect(batch).not.toBeNull();
      const inBatch = await db().batchStudent.count({where: {batchId: batch?.id}});
      expect(inBatch).toBe(18);

      // The slips are the only place the passwords exist.
      const download = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('link', {name: 'Print slips for 18 students'}).click(),
      ]).then(([event]) => event);

      const path = await download.path();
      // pdf.js refuses a Node Buffer, so hand it the bytes as a plain array.
      const items = await pdfTextItems(new Uint8Array(await readFile(path)));

      const prn = goodPrns[0]!;
      const password = passwordForPrn(items, prn);
      expect(password, 'the slip prints a password for the first student').toBeTruthy();

      // And the point of all of it: that student can sign in.
      await signOut(page);
      await signIn(page, prn, password!);
      await expect(page).toHaveURL(/\/s$/);
    } finally {
      await cleanUp(prefix, batchName);
    }
  });
}

/**
 * A student who mistypes the slip in front of a class is locked out for
 * fifteen minutes (spec §16). A teacher should not have to reset the password
 * — and reprint a slip — to get them into the exam.
 */
test('a teacher unlocks a student who mistyped their slip', async ({page}) => {
  const locked = {prn: '2026SUJC01236', name: 'Rohan Shinde', password: 'Kx7mP2qe'};

  await db().user.updateMany({
    where: {loginId: locked.prn},
    data: {failedLogins: 5, lockedUntil: new Date(Date.now() + 15 * 60_000)},
  });

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/students');

  const row = page.getByRole('row', {name: new RegExp(locked.name)});
  await expect(row.getByText('Locked')).toBeVisible();

  await row.getByRole('checkbox').check();
  await submit(page, page.getByRole('button', {name: 'Unlock account'}));

  await expect(row.getByText('Active').or(row.getByText('New'))).toBeVisible();
  const after = await db().user.findUnique({where: {loginId: locked.prn}});
  expect(after?.lockedUntil).toBeNull();
  expect(after?.failedLogins).toBe(0);

  // It is an unlock, not a reset: the password on the slip still works.
  await signOut(page);
  await signIn(page, locked.prn, locked.password);
  await expect(page).toHaveURL(/\/s$/);
});

test('a file with no PRN column is refused before anything is created', async ({page}) => {
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/students');

  await upload(page, {
    name: 'nameless.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Full name*,Standard*,Stream*,Division*,Academic year*\nA B,12,Science,A,2026-27\n',
    ),
  });

  await expect(page.getByText(/has no prn column/i)).toBeVisible();
  // Every row failed, so there is nothing to import and the button says so.
  await expect(page.getByRole('button', {name: /import 0/i})).toBeDisabled();
});
