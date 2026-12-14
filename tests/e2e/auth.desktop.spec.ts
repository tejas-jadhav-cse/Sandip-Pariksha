import {type Page, expect, test} from '@playwright/test';
import {AUDIT} from '../../lib/audit';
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

/**
 * The parts of M2 that need a desktop surface.
 *
 * Two reasons a spec belongs here rather than in auth.spec.ts: it reads the
 * sidebar, which the phone layout collapses, or it touches the single
 * super-admin account — there is only one, so running it in both Playwright
 * projects at once would have the two runs stepping on each other's
 * failed-attempt count.
 */

const SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_INITIAL_PASSWORD ?? 'SuperAdmin@123';

async function signInSuperAdmin(page: Page, email: string, code?: string): Promise<void> {
  await page.goto('/sa/login');
  await page.getByRole('textbox', {name: /Email/}).fill(email);
  await page.getByRole('textbox', {name: /^Password/}).fill(SUPER_ADMIN_PASSWORD);
  if (code) await fillCode(page, code);
  await submit(page, page.getByRole('button', {name: 'Sign in', exact: true}));
}

test.describe('the signed-in shell', () => {
  test.beforeEach(async ({page}) => {
    await unlock(DEMO.science.loginId);
    await signOut(page);
  });

  test('shows who is signed in and can sign them out again', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await expect(page).toHaveURL(/\/s$/);

    await expect(page.getByText('Aarav Patil')).toBeVisible();
    await expect(page.getByText(DEMO.science.loginId)).toBeVisible();

    // v2 §2: the sidebar button asks first; the dialog's own button signs out.
    await page.getByRole('button', {name: 'Sign out'}).click();
    await submit(page, page.getByRole('alertdialog').getByRole('button', {name: 'Sign out'}));
    await expect(page).toHaveURL(/\/login/);

    // The cookie is gone, not merely ignored: going back lands on sign-in.
    await page.goto('/s');
    await expect(page).toHaveURL(/\/login\?next=/);
  });
});

test.describe('super admin', () => {
  // One account, one enrolment: these must not overlap each other.
  test.describe.configure({mode: 'serial'});

  test('cannot sign in without a code', async ({page}) => {
    const {email} = await ensureSuperAdminEnrolled(page);
    await unlock(email);

    await signInSuperAdmin(page, email);

    await expect(page.getByText('Authenticator code needed')).toBeVisible();
    await expect(page).toHaveURL(/\/sa\/login$/);
  });

  test('is refused a code from the wrong app', async ({page}) => {
    const {email} = await ensureSuperAdminEnrolled(page);
    await unlock(email);

    await signInSuperAdmin(page, email, '000000');

    await expect(page.getByText('That code did not match')).toBeVisible();
    await expect(page).toHaveURL(/\/sa\/login$/);
  });

  test('signs in with email, password and the current code', async ({page}) => {
    const {email, secret} = await ensureSuperAdminEnrolled(page);
    await unlock(email);

    await signInSuperAdmin(page, email, await totpFresh(secret));

    await expect(page).toHaveURL(/\/sa$/);
  });

  test('every sign-in is written to the audit log', async ({page}) => {
    const {email, secret} = await ensureSuperAdminEnrolled(page);
    await unlock(email);

    const admin = await db().user.findUnique({where: {loginId: email}});
    expect(admin).not.toBeNull();
    const where = {actorId: admin!.id, action: AUDIT.loginSuccess};
    const before = await db().auditLog.count({where});

    await signInSuperAdmin(page, email, await totpFresh(secret));
    await expect(page).toHaveURL(/\/sa$/);

    await expect.poll(() => db().auditLog.count({where})).toBeGreaterThan(before);
  });
});
