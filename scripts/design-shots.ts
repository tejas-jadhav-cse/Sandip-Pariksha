/**
 * Screenshot app screens at the design canvas widths, for comparing against
 * `design/*.dc.html` (CLAUDE.md §0.11).
 *
 *   pnpm design:shots                      # every route below, 1440 and 390
 *   pnpm design:shots /login /sa/login     # just these routes
 *   pnpm design:shots --as 2026SUJC01234 Kx7mP2qa /s /change-password
 *
 * `--as <login id> <password>` signs in through the real form first, which is
 * the only way to photograph a page behind the guard. Use a demo account from
 * the README table; nothing here is meant to run against real students.
 *
 * Needs a server already running (`pnpm dev`, or the docker stack).
 * Override with BASE_URL=http://localhost:3000.
 *
 * Output goes to .design-shots/ (gitignored).
 */
import {mkdir} from 'node:fs/promises';
import {type BrowserContext, chromium} from '@playwright/test';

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

        const page = await context.newPage();
        await page.goto(`${BASE_URL}${route}`, {waitUntil: 'networkidle'});

        const slug = route === '/' ? 'root' : route.replace(/^\//, '').replace(/\//g, '-');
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
