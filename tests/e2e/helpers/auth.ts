import type {Locator, Page} from '@playwright/test';
import {expect} from '@playwright/test';
import {PrismaClient} from '@prisma/client';
import {generateSync} from 'otplib';

/**
 * Helpers shared by the auth specs.
 *
 * These talk to the same database the dev server uses, which is what makes the
 * lockout and TOTP tests deterministic: they can put an account back to a
 * known state instead of depending on whatever a previous run left behind.
 */

const globalForPrisma = globalThis as unknown as {e2ePrisma?: PrismaClient};

export function db(): PrismaClient {
  globalForPrisma.e2ePrisma ??= new PrismaClient();
  return globalForPrisma.e2ePrisma;
}

export const DEMO = {
  science: {loginId: '2026SUJC01234', password: 'Kx7mP2qa', home: '/s'},
  commerce: {loginId: '2026SUJC02234', password: 'Kx7mP2qb', home: '/s'},
  eleventh: {loginId: '2026SUJC03234', password: 'Kx7mP2qc', home: '/s'},
  faculty: {loginId: 'FAC-IT-007', password: 'Faculty@123', home: '/f'},
} as const;

/**
 * Two accounts the lockout tests may burn, one per Playwright project, so the
 * desktop and mobile runs cannot lock each other out mid-assertion.
 */
export const LOCKABLE: Record<string, {loginId: string; password: string}> = {
  'desktop-chromium': {loginId: '2026SUJC01237', password: 'Kx7mP2qf'},
  'mobile-chrome': {loginId: '2026SUJC01238', password: 'Kx7mP2qg'},
};

/** Clears any lock and failed-attempt count left by an earlier run. */
export async function unlock(loginId: string): Promise<void> {
  await db().user.updateMany({
    where: {loginId},
    data: {failedLogins: 0, lockedUntil: null},
  });
}

export async function signIn(page: Page, loginId: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByRole('textbox', {name: /PRN or faculty ID/}).fill(loginId);
  await page.getByRole('textbox', {name: /^Password/}).fill(password);
  await submit(page, page.getByRole('button', {name: 'Sign in', exact: true}));
}

/**
 * Clicks a server-action button and waits for the action to finish.
 *
 * This matters more than it looks, in two ways.
 *
 * A test that navigates straight after the click cancels the action mid-flight,
 * so the session cookie is never set and the next page looks like a refused
 * sign-in. Waiting for the POST covers both outcomes — a redirect away, or the
 * same page with an error banner — because either way the cookie jar is settled
 * by the time the response lands.
 *
 * But the POST answering is not the end of it. React keeps the form pending
 * until the whole transition the action started has finished, and that includes
 * the router refresh it asks for. On a dev server that refresh can queue behind
 * a route compile, or behind another spec's Argon2 hashes, so the button can
 * still read "Signing in…" seconds after the response arrived — long enough for
 * an assertion on the error banner to time out against a form that had not
 * re-rendered yet. So wait for the form to come back to life, or for the page to
 * leave it behind.
 */
export async function submit(page: Page, button: Locator): Promise<void> {
  const action = page.waitForResponse((response) => response.request().method() === 'POST', {
    timeout: 30_000,
  });
  await button.click();
  await action;

  await expect
    .poll(async () => (await button.count()) === 0 || (await button.isEnabled()), {
      timeout: 30_000,
      message: 'the server action never settled: the button is still pending',
    })
    .toBe(true);
}

export async function signOut(page: Page): Promise<void> {
  await page.context().clearCookies();
}

/** Types a six-digit code into the super admin's digit boxes. */
export async function fillCode(page: Page, code: string): Promise<void> {
  await page.getByRole('textbox', {name: 'Digit 1'}).click();
  await page.keyboard.type(code);
}

export function totpNow(secret: string): string {
  return generateSync({strategy: 'totp', secret, period: 30});
}

/**
 * Signs the super admin in, enrolling an authenticator the first time.
 *
 * There is one super admin and the auth specs deliberately fail sign-ins with
 * it, so this starts from a known state rather than from whatever they left.
 */
export async function signInSuperAdmin(page: Page): Promise<void> {
  const {email, secret} = await ensureSuperAdminEnrolled(page);
  await unlock(email);
  await signOut(page);

  await page.goto('/sa/login');
  await page.getByRole('textbox', {name: /Email/}).fill(email);
  await page
    .getByRole('textbox', {name: /^Password/})
    .fill(process.env.SUPER_ADMIN_INITIAL_PASSWORD ?? 'SuperAdmin@123');
  await submit(page, page.getByRole('button', {name: /Sign in/}));

  await fillCode(page, totpNow(secret));
  await submit(page, page.getByRole('button', {name: /Sign in|Confirm/}));
  await expect(page).toHaveURL(/\/sa$/);
}

/**
 * Makes sure the super admin has an authenticator enrolled, and returns its
 * secret so a test can produce a valid code.
 *
 * Enrolment is driven through the UI the first time, because that flow is
 * itself part of what M2 has to deliver; afterwards the stored secret is read
 * straight from the database.
 */
export async function ensureSuperAdminEnrolled(
  page: Page,
): Promise<{email: string; secret: string}> {
  const email = process.env.SUPER_ADMIN_EMAIL ?? 'it.admin@sandipuniversity.edu.in';
  const password = process.env.SUPER_ADMIN_INITIAL_PASSWORD ?? 'SuperAdmin@123';

  await unlock(email);
  const existing = await db().user.findUnique({where: {loginId: email}});
  if (existing?.totpSecret) return {email, secret: existing.totpSecret};

  await page.goto('/sa/login');
  await page.getByRole('textbox', {name: /Email/}).fill(email);
  await page.getByRole('textbox', {name: /^Password/}).fill(password);
  await submit(page, page.getByRole('button', {name: /Sign in/}));

  await expect(page.getByText('Set up your authenticator app')).toBeVisible();

  const stored = await db().user.findUnique({where: {loginId: email}});
  // Nothing is written until a code confirms it, so read the key off the page.
  const typedKey = await page.getByLabel('Setup key').innerText();
  const secret = typedKey.replace(/\s+/g, '');
  expect(stored?.totpSecret ?? null).toBeNull();

  await fillCode(page, totpNow(secret));
  await submit(page, page.getByRole('button', {name: /Confirm and sign in/}));
  await expect(page).toHaveURL(/\/sa$/);

  await signOut(page);
  return {email, secret};
}
