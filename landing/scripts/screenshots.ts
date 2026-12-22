/**
 * Real screens for the landing page (D-167).
 *
 *   pnpm landing:screenshots
 *
 * Signs in to a running LMS with the seed's DEMO accounts (invented names,
 * never a real student) and photographs two screens at a fixed 1280×800, in
 * light and in dark, as AVIF and WebP:
 *
 *   landing/public/lp/shots/student-home-{light,dark}[-640].{avif,webp}
 *   landing/public/lp/shots/faculty-questions-{light,dark}[-640].{avif,webp}
 *
 * The LMS pins light mode (D-04, dark mode is Phase 2), so "dark" is taken the
 * way scripts/polish-shots.ts does it: `color-scheme: dark` forced on the
 * theme root, which flips every Astryx light-dark() token — exactly what the
 * screen will look like once dark mode ships, with nothing in the product
 * changed.
 *
 * Needs the LMS running on LMS_URL (default http://127.0.0.1:3000) with the
 * dev seed (`pnpm db:seed`, SEED_SAMPLE=true). Refuses to run against
 * anything that is not localhost, so a production roster can never end up
 * on the public page.
 */
import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {type Browser, type BrowserContext, chromium} from '@playwright/test';
import sharp from 'sharp';

const LMS_URL = (process.env.LMS_URL ?? 'http://127.0.0.1:3000').replace(/\/+$/, '');
const OUT_DIR = path.join(process.cwd(), 'landing/public/lp/shots');
const WIDTH = 1280;
const HEIGHT = 800;
const THEMES = ['light', 'dark'] as const;
type ThemeName = (typeof THEMES)[number];

/** The seed's demo accounts (README §18). Development data only. */
const STUDENT = {loginId: '2026SUJC01234', password: 'Kx7mP2qa'};
const FACULTY = {loginId: 'FAC-IT-007', password: 'Faculty@123'};

const DARK_CSS = `[data-theme="light"]{color-scheme:dark !important}`;
/** No dev overlay badge, no caret, no in-flight entrance in the photo. */
const CLEAN_CSS = `nextjs-portal{display:none !important}*{caret-color:transparent !important}`;

const SHOTS = [
  {name: 'student-home', account: STUDENT, route: '/s'},
  {name: 'faculty-questions', account: FACULTY, route: '/f/questions'},
] as const;

function assertLocal(url: string) {
  const host = new URL(url).hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) {
    throw new Error(`LMS_URL must be a local dev server with demo data, not ${host}.`);
  }
}

type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

async function signIn(
  browser: Browser,
  account: {loginId: string; password: string},
): Promise<StorageState> {
  // English, whatever the demo account was last left in (the cookie wins).
  const context = await browser.newContext({locale: 'en-IN', timezoneId: 'Asia/Kolkata'});
  await context.addCookies([{name: 'NEXT_LOCALE', value: 'en', url: LMS_URL}]);
  const page = await context.newPage();
  await page.goto(`${LMS_URL}/login`, {waitUntil: 'networkidle'});
  await page.getByRole('textbox', {name: /PRN or faculty ID/}).fill(account.loginId);
  await page.getByRole('textbox', {name: /^Password/}).fill(account.password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/login'), {timeout: 90_000}),
    page.getByRole('button', {name: 'Sign in', exact: true}).click(),
  ]);
  const state = await context.storageState();
  await context.close();
  return state;
}

async function photograph(
  browser: Browser,
  state: StorageState,
  route: string,
  theme: ThemeName,
): Promise<Buffer> {
  const context = await browser.newContext({
    storageState: state,
    viewport: {width: WIDTH, height: HEIGHT},
    deviceScaleFactor: 1,
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  await context.addCookies([{name: 'NEXT_LOCALE', value: 'en', url: LMS_URL}]);
  const page = await context.newPage();
  await page.goto(`${LMS_URL}${route}`, {waitUntil: 'networkidle', timeout: 120_000});
  await page.addStyleTag({content: CLEAN_CSS + (theme === 'dark' ? DARK_CSS : '')});
  // A dev machine rarely runs the background worker, and the faculty layout
  // then shows its "automatic jobs are paused" notice (components/admin/
  // WorkerBanner.tsx). That is the state of this laptop, not of the product,
  // so the notice is taken out of the photo. Nothing else is touched.
  // A string, not a function: tsx's helpers do not exist inside the page.
  await page.evaluate(`(() => {
    const title = 'Some automatic jobs are paused';
    const bodyStart = 'Exams still work.';
    const t = (el) => (el.textContent || '').trim();
    // The smallest element holding the notice's title and its text...
    let box = [...document.querySelectorAll('body *')]
      .filter((el) => t(el).includes(title) && t(el).includes(bodyStart))
      .sort((a, b) => t(a).length - t(b).length)[0];
    // ...then out through wrappers that add nothing else.
    while (box && box.parentElement && t(box.parentElement) === t(box)) box = box.parentElement;
    if (box) box.remove();
  })()`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  const png = await page.screenshot({type: 'png'});
  await context.close();
  return png;
}

/** Full size for desktops, half size for phones (Screenshot.tsx srcset). */
async function save(name: string, theme: ThemeName, png: Buffer) {
  await saveAt(name, theme, png, WIDTH, '');
  await saveAt(name, theme, png, WIDTH / 2, `-${WIDTH / 2}`);
}

async function saveAt(name: string, theme: ThemeName, png: Buffer, width: number, suffix: string) {
  const base = path.join(OUT_DIR, `${name}-${theme}${suffix}`);
  const image = sharp(png).resize(width, Math.round((width * HEIGHT) / WIDTH), {fit: 'cover'});
  const [webp, avif] = await Promise.all([
    image.clone().webp({quality: 78}).toBuffer(),
    image.clone().avif({quality: 55}).toBuffer(),
  ]);
  await writeFile(`${base}.webp`, webp);
  await writeFile(`${base}.avif`, avif);
  console.log(
    `${path.relative(process.cwd(), base)}  webp ${(webp.length / 1024).toFixed(0)} KB  avif ${(avif.length / 1024).toFixed(0)} KB`,
  );
}

async function main() {
  assertLocal(LMS_URL);
  await mkdir(OUT_DIR, {recursive: true});
  const browser = await chromium.launch();
  try {
    const sessions = new Map<string, StorageState>();
    for (const shot of SHOTS) {
      let state = sessions.get(shot.account.loginId);
      if (!state) {
        state = await signIn(browser, shot.account);
        sessions.set(shot.account.loginId, state);
      }
      for (const theme of THEMES) {
        await save(shot.name, theme, await photograph(browser, state, shot.route, theme));
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
