/**
 * Screenshot app screens at the design canvas widths, for comparing against
 * `design/*.dc.html` (CLAUDE.md §0.11).
 *
 *   pnpm design:shots                      # every route below, 1440 and 390
 *   pnpm design:shots /login /sa/login     # just these routes
 *
 * Needs a server already running (`pnpm dev`, or the docker stack).
 * Override with BASE_URL=http://localhost:3000.
 *
 * Output goes to .design-shots/ (gitignored).
 */
import {mkdir} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';
const OUT_DIR = '.design-shots';

/** Desktop canvas is 1440 wide, mobile 390x844 (design/canvas.json). */
const VIEWPORTS = [
  {name: '1440', width: 1440, height: 900},
  {name: '390', width: 390, height: 844},
];

const DEFAULT_ROUTES = ['/login', '/sa/login', '/s', '/f', '/sa'];

async function main(): Promise<void> {
  const routes = process.argv.slice(2).filter((arg) => arg.startsWith('/'));
  const targets = routes.length > 0 ? routes : DEFAULT_ROUTES;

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
