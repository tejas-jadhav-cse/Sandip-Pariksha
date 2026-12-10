/**
 * Screenshot app screens at the design canvas widths, for comparing against
 * `design/*.dc.html` (CLAUDE.md §0.11).
 *
 *   pnpm design:shots                      # every route below, 1440 and 390
 *   pnpm design:shots /login /sa/login     # just these routes
 *   pnpm design:shots --as 2026SUJC01234 Kx7mP2qa /s /change-password
 *   pnpm design:shots --sa /sa/syllabus
 *
 * `--as <login id> <password>` signs in through the real form first, which is
 * the only way to photograph a page behind the guard. Use a demo account from
 * the README table; nothing here is meant to run against real students.
 *
 * `--sa` does the same for the super admin, reading the enrolled authenticator
 * secret straight out of the database — a development convenience, and the one
 * place in this repo that generates a code instead of asking a person for one.
 * It needs the account to have finished TOTP setup already.
 *
 * Needs a server already running (`pnpm dev`, or the docker stack).
 * Override with BASE_URL=http://localhost:3000.
 *
 * Output goes to .design-shots/ (gitignored).
 */
import {mkdir} from 'node:fs/promises';
import {type BrowserContext, chromium} from '@playwright/test';
import {PrismaClient} from '@prisma/client';
import {generateSync} from 'otplib';

if (!process.env.DATABASE_URL) process.loadEnvFile();

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';
const OUT_DIR = '.design-shots';

/** Desktop canvas is 1440 wide, mobile 390x844 (design/canvas.json). */
const VIEWPORTS = [
  {name: '1440', width: 1440, height: 900},
  {name: '390', width: 390, height: 844},
];

const DEFAULT_ROUTES = ['/login', '/sa/login', '/s', '/f', '/sa'];

/** Signs the context in through the real form, so the guard lets the page render. */
async function signIn(context: BrowserContext, loginId: string, password: string): Promise<void> {
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/login`, {waitUntil: 'networkidle'});
  await page.getByRole('textbox', {name: /PRN or faculty ID/}).fill(loginId);
  await page.getByRole('textbox', {name: /^Password/}).fill(password);
  const action = page.waitForResponse((r) => r.request().method() === 'POST', {timeout: 30_000});
  await page.getByRole('button', {name: 'Sign in', exact: true}).click();
  await action;
  await page.close();
}

/** The same, for the super admin's email + password + authenticator code. */
async function signInSuperAdmin(context: BrowserContext): Promise<void> {
  const email = process.env.SUPER_ADMIN_EMAIL ?? '';
  const password = process.env.SUPER_ADMIN_INITIAL_PASSWORD ?? '';
  if (!email || !password) throw new Error('--sa needs SUPER_ADMIN_* in the environment');

  const prisma = new PrismaClient();
  const user = await prisma.user.findUnique({where: {loginId: email}});
  await prisma.$disconnect();
  if (!user?.totpSecret) {
    throw new Error('The super admin has not finished authenticator setup; sign in once by hand');
  }

  const page = await context.newPage();
  await page.goto(`${BASE_URL}/sa/login`, {waitUntil: 'networkidle'});
  await page.getByRole('textbox', {name: /Email/}).fill(email);
  await page.getByRole('textbox', {name: /^Password/}).fill(password);
  const first = page.waitForResponse((r) => r.request().method() === 'POST', {timeout: 30_000});
  await page.getByRole('button', {name: /Sign in/}).click();
  await first;

  await page.getByRole('textbox', {name: 'Digit 1'}).click();
  await page.keyboard.type(generateSync({strategy: 'totp', secret: user.totpSecret, period: 30}));
  const second = page.waitForResponse((r) => r.request().method() === 'POST', {timeout: 30_000});
  await page.getByRole('button', {name: /Sign in|Confirm/}).click();
  await second;
  await page.close();
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const routes = args.filter((arg) => arg.startsWith('/'));
  const targets = routes.length > 0 ? routes : DEFAULT_ROUTES;

  const asIndex = args.indexOf('--as');
  const account =
    asIndex === -1 ? null : {loginId: args[asIndex + 1] ?? '', password: args[asIndex + 2] ?? ''};
  if (account && (!account.loginId || !account.password)) {
    throw new Error('--as needs a login id and a password');
  }
  const asSuperAdmin = args.includes('--sa');

  await mkdir(OUT_DIR, {recursive: true});
  const browser = await chromium.launch();

  try {
    for (const route of targets) {
      for (const viewport of VIEWPORTS) {
        const context = await browser.newContext({
          viewport: {width: viewport.width, height: viewport.height},
          locale: 'en-IN',
          timezoneId: 'Asia/Kolkata',
        });
        if (account) await signIn(context, account.loginId, account.password);
        if (asSuperAdmin) await signInSuperAdmin(context);

        const page = await context.newPage();
        await page.goto(`${BASE_URL}${route}`, {waitUntil: 'networkidle'});

        // A route may carry a query — `/s/practice?tab=custom` is its own
        // screen — and `?` and `=` are not filename characters on Windows.
        const slug =
          route === '/'
            ? 'root'
            : route
                .replace(/^\//, '')
                .replace(/[^a-zA-Z0-9]+/g, '-')
                .replace(/-+$/, '');
        const file = `${OUT_DIR}/${slug}-${viewport.name}.png`;
        await page.screenshot({path: file, fullPage: true});
        console.log(`${file}  (${route} @ ${viewport.width}px)`);

        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
