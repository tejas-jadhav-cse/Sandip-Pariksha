import {readFile} from 'node:fs/promises';
import {expect, test} from '@playwright/test';
import {
  DEMO,
  db,
  ensureSuperAdminEnrolled,
  fillCode,
  signIn,
  signOut,
  submit,
  totpFresh,
  unlock,
} from './helpers/auth';
import {passwordForPrn, pdfTextItems} from './helpers/pdf';

/**
 * M3 — batches (spec §12.3) and faculty accounts (spec §12.4).
 *
 * Both are small CRUD screens, but they carry the same password rule as the
 * students screen: a faculty password is readable exactly once, on the slip.
 */

test.describe.configure({mode: 'serial'});

test('a teacher creates, renames and deletes a batch', async ({page}) => {
  const name = `E2E batch ${Date.now().toString().slice(-6)}`;
  const renamed = `${name} B`;

  try {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto('/f/batches');

    await page.getByRole('button', {name: 'New batch'}).click();
    await page.getByRole('textbox', {name: 'Batch'}).fill(name);
    await submit(page, page.getByRole('button', {name: 'New batch', exact: true}).last());
    await expect(page.getByRole('cell', {name, exact: true})).toBeVisible();

    // Rename and Delete sit behind the row's MoreMenu; Members is the one
    // action in sight.
    const row = page.getByRole('row', {name: new RegExp(name)});
    await row.getByRole('button', {name: `More actions for ${name}`}).click();
    await page.getByRole('menuitem', {name: 'Rename'}).click();
    await page.getByRole('textbox', {name: 'Batch'}).fill(renamed);
    await submit(page, page.getByRole('button', {name: 'Save'}));
    await expect(page.getByRole('cell', {name: renamed, exact: true})).toBeVisible();

    await page
      .getByRole('row', {name: new RegExp(renamed)})
      .getByRole('button', {name: `More actions for ${renamed}`})
      .click();
    await page.getByRole('menuitem', {name: 'Delete'}).click();
    await submit(page, page.getByRole('button', {name: 'Delete', exact: true}).last());
    await expect(page.getByRole('cell', {name: renamed, exact: true})).toHaveCount(0);
  } finally {
    await db().batch.deleteMany({where: {name: {in: [name, renamed]}}});
  }
});

test('the super admin adds a faculty member who then signs in from the slip', async ({page}) => {
  const facultyId = `FAC-E2E-${Date.now().toString().slice(-6)}`;
  const {email, secret} = await ensureSuperAdminEnrolled(page);
  // There is one super admin, and the auth specs deliberately fail sign-ins
  // with it. Start from a known state rather than from whatever they left.
  await unlock(email);

  try {
    await page.goto('/sa/login');
    await page.getByRole('textbox', {name: /Email/}).fill(email);
    await page
      .getByRole('textbox', {name: /^Password/})
      .fill(process.env.SUPER_ADMIN_INITIAL_PASSWORD ?? 'SuperAdmin@123');
    await submit(page, page.getByRole('button', {name: /Sign in/}), {
      visible: page.getByRole('textbox', {name: 'Digit 1'}),
    });
    await fillCode(page, await totpFresh(secret));
    await submit(page, page.getByRole('button', {name: /Sign in|Confirm/}), {
      url: (url) => url.pathname === '/sa',
    });

    await page.goto('/sa/faculty');
    await page.getByRole('button', {name: 'Add faculty member'}).click();
    await page.getByRole('textbox', {name: 'Faculty ID'}).fill(facultyId);
    await page.getByRole('textbox', {name: 'Name', exact: true}).fill('E2E Teacher');
    await submit(page, page.getByRole('button', {name: 'Add faculty member', exact: true}).last());

    await expect(page.getByText('A password was issued for 1 faculty member.')).toBeVisible();

    const download = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', {name: 'Print slips'}).click(),
    ]).then(([event]) => event);

    const items = await pdfTextItems(new Uint8Array(await readFile(await download.path())));
    const password = passwordForPrn(items, facultyId);
    expect(password, 'the faculty slip prints a password').toBeTruthy();

    await signOut(page);
    await signIn(page, facultyId, password!);
    await expect(page).toHaveURL(/\/f$/);
  } finally {
    const user = await db().user.findUnique({where: {loginId: facultyId}});
    if (user) {
      await db().session.deleteMany({where: {userId: user.id}});
      await db().facultyProfile.deleteMany({where: {userId: user.id}});
      await db().user.delete({where: {id: user.id}});
    }
  }
});
