/**
 * Before/after screenshots for the UI polish pass (DECISIONS.md D-120).
 *
 *   pnpm polish:shots <area> <phase>      # area: student | exam | faculty | admin
 *   pnpm polish:shots student before
 *   pnpm polish:shots faculty after /f/students    # just these routes
 *
 * Every screen is photographed at 1440 and 390 wide, in light and in dark.
 * The app pins light mode (D-04: dark mode is Phase 2), so "dark" here means
 * the page is rendered with `color-scheme: dark` forced on the theme root —
 * every Astryx token is a light-dark() pair, so this is exactly what the
 * screen will look like once dark mode is switched on, and it shows every
 * colour that fails to follow the tokens. Nothing in the product changes.
 *
 * Needs a server already running (BASE_URL, default http://127.0.0.1:3000)
 * and the demo accounts from the README. Output:
 * design/polish/<area>/<phase>/<screen>-<width>-<light|dark>.jpg
 */
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {type Browser, type BrowserContext, type Page, chromium} from '@playwright/test';
import {PrismaClient} from '@prisma/client';
import {generateSync} from 'otplib';

if (!process.env.DATABASE_URL) process.loadEnvFile();

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';
const VIEWPORTS = [
  {name: '1440', width: 1440, height: 900},
  {name: '390', width: 390, height: 844},
] as const;
const THEMES = ['light', 'dark'] as const;
type ThemeName = (typeof THEMES)[number];

const STUDENT = {loginId: '2026SUJC01234', password: 'Kx7mP2qa'};
const FACULTY = {loginId: 'FAC-IT-007', password: 'Faculty@123'};

const prisma = new PrismaClient();

/** Forces the dark half of every light-dark() token without touching the app. */
const DARK_CSS = `[data-theme="light"]{color-scheme:dark !important}`;

type Shot = {
  name: string;
  route: string;
  /** Runs after the page loads, before the photo (open a dialog, pick a tab). */
  prepare?: (page: Page) => Promise<void>;
};

async function signIn(context: BrowserContext, account: {loginId: string; password: string}) {
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/login`, {waitUntil: 'networkidle'});
  await page.getByRole('textbox', {name: /PRN or faculty ID/}).fill(account.loginId);
  await page.getByRole('textbox', {name: /^Password/}).fill(account.password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/login'), {timeout: 60_000}),
    page.getByRole('button', {name: 'Sign in', exact: true}).click(),
  ]);
  await page.close();
}

async function signInSuperAdmin(context: BrowserContext) {
  const email = process.env.SUPER_ADMIN_EMAIL ?? '';
  const password = process.env.SUPER_ADMIN_INITIAL_PASSWORD ?? '';
  const user = await prisma.user.findUnique({where: {loginId: email}});
  if (!user?.totpSecret) throw new Error('Super admin has not finished authenticator setup');
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/sa/login`, {waitUntil: 'networkidle'});
  await page.getByRole('textbox', {name: /Email/}).fill(email);
  await page.getByRole('textbox', {name: /^Password/}).fill(password);
  await page.getByRole('button', {name: /Sign in/}).click();
  await page.getByRole('textbox', {name: 'Digit 1'}).click();
  await page.keyboard.type(generateSync({strategy: 'totp', secret: user.totpSecret, period: 30}));
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/sa/login'), {timeout: 60_000}),
    page.getByRole('button', {name: /Sign in|Confirm/}).click(),
  ]);
  await page.close();
}

async function studentShots(): Promise<Shot[]> {
  const user = await prisma.user.findUniqueOrThrow({where: {loginId: STUDENT.loginId}});
  const submitted = await prisma.attempt.findFirst({
    where: {userId: user.id, status: 'SUBMITTED', isPreview: false, paper: {kind: 'FULL_MOCK'}},
    orderBy: {submittedAt: 'desc'},
    select: {id: true},
  });
  const chapter = await prisma.chapter.findFirst({
    where: {code: {startsWith: 'SCI-'}, version: {status: 'ACTIVE'}},
    orderBy: {number: 'asc'},
    select: {code: true},
  });
  const shots: Shot[] = [
    {name: 'home', route: '/s'},
    {name: 'syllabus', route: '/s/syllabus'},
    {name: 'chapter', route: `/s/syllabus/${chapter?.code ?? 'SCI-1'}`},
    {name: 'roadmaps', route: '/s/roadmap'},
    {name: 'practice', route: '/s/practice'},
    {name: 'tests', route: '/s/tests'},
    {name: 'tests-build', route: '/s/tests/build'},
    {name: 'live', route: '/s/live'},
    {name: 'progress', route: '/s/progress'},
    {name: 'search', route: '/s/search?q=event'},
  ];
  if (submitted) {
    shots.push({name: 'result', route: `/s/result/${submitted.id}`});
    shots.push({name: 'review', route: `/s/review/${submitted.id}`});
  }
  return shots;
}

async function facultyShots(): Promise<Shot[]> {
  const student = await prisma.user.findUniqueOrThrow({where: {loginId: STUDENT.loginId}});
  const live = await prisma.liveExam.findFirst({
    orderBy: {scheduledAt: 'desc'},
    select: {id: true},
  });
  const roadmap = await prisma.roadmapAsset.findFirst({select: {id: true}}).catch(() => null);
  const shots: Shot[] = [
    {name: 'dashboard', route: '/f'},
    {name: 'students', route: '/f/students'},
    {name: 'student-profile', route: `/f/students/${student.id}`},
    {name: 'batches', route: '/f/batches'},
    {name: 'structure', route: '/f/structure'},
    {name: 'content', route: '/f/content'},
    {name: 'roadmaps', route: '/f/roadmaps'},
    {name: 'questions', route: '/f/questions'},
    {name: 'live', route: '/f/live'},
    {name: 'live-new', route: '/f/live/new'},
    {name: 'checking', route: '/f/checking'},
    {name: 'flags', route: '/f/flags'},
    {name: 'analytics', route: '/f/analytics'},
  ];
  if (roadmap) shots.splice(7, 0, {name: 'roadmap-board', route: `/f/roadmaps/${roadmap.id}`});
  if (live) shots.splice(11, 0, {name: 'control-room', route: `/f/live/${live.id}`});
  return shots;
}

function adminShots(): Shot[] {
  return [
    {name: 'overview', route: '/sa'},
    {name: 'faculty', route: '/sa/faculty'},
    {name: 'syllabus', route: '/sa/syllabus'},
    {name: 'settings', route: '/sa/settings'},
    {name: 'audit', route: '/sa/audit'},
    {name: 'backups', route: '/sa/backups'},
  ];
}

/** Extra CSS for each context, injected into the page right before a photo. */
const pageCss = new WeakMap<BrowserContext, string>();

type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

/** Signs in once and hands back the cookies, so every variant reuses them. */
async function sessionFor(browser: Browser, login: (context: BrowserContext) => Promise<void>) {
  const context = await browser.newContext({locale: 'en-IN', timezoneId: 'Asia/Kolkata'});
  await login(context);
  const state = await context.storageState();
  await context.close();
  return state;
}

async function newContext(
  browser: Browser,
  width: number,
  height: number,
  theme: ThemeName,
  storageState?: StorageState,
) {
  const context = await browser.newContext({
    storageState,
    viewport: {width, height},
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  // The dev server's floating "N" badge sits on the sidebar footer; it is not
  // part of the app. Injected after load (see snap): a style added before
  // hydration is dropped when React takes over the <head>.
  pageCss.set(context, `nextjs-portal{display:none !important}${theme === 'dark' ? DARK_CSS : ''}`);
  return context;
}

async function snap(page: Page, file: string) {
  // The lobby polls for the realtime server and never goes idle; give up
  // waiting after a few seconds rather than the default thirty.
  await page.waitForLoadState('networkidle', {timeout: 8_000}).catch(() => {});
  await page.addStyleTag({content: pageCss.get(page.context()) ?? ''});
  await page.waitForTimeout(400);
  await page.screenshot({path: file, fullPage: true, type: 'jpeg', quality: 70});
  console.log(file);
  if (page.viewportSize()?.width === 390) await auditPhone(page);
}

/**
 * At 390px: does anything scroll sideways, and which visible controls are
 * smaller than a 44px touch target? Logged, not enforced — a table that
 * scrolls inside its own card is fine; the page itself scrolling is not.
 */
async function auditPhone(page: Page) {
  const report = await page.evaluate(() => {
    const doc = document.documentElement;
    const overflow = doc.scrollWidth - window.innerWidth;
    const small: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(
      'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab]',
    )) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden') continue;
      // Links inside running text are exempt (WCAG 2.5.8 inline exception).
      if (el.tagName === 'A' && style.display === 'inline') continue;
      if (rect.height < 44 || rect.width < 24) {
        const label = (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).trim();
        small.push(
          `${el.tagName.toLowerCase()} "${label.slice(0, 30)}" ${Math.round(rect.width)}x${Math.round(rect.height)}`,
        );
      }
    }
    return {overflow, small};
  });
  if (report.overflow > 0) console.log(`  AUDIT overflow ${report.overflow}px`);
  if (report.small.length)
    console.log(`  AUDIT small targets: ${report.small.slice(0, 8).join('; ')}`);
}

async function photographRoutes(
  browser: Browser,
  outDir: string,
  shots: Shot[],
  login: (context: BrowserContext) => Promise<void>,
) {
  const state = await sessionFor(browser, login);
  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      const context = await newContext(browser, viewport.width, viewport.height, theme, state);
      const page = await context.newPage();
      for (const shot of shots) {
        const file = `${outDir}/${shot.name}-${viewport.name}-${theme}.jpg`;
        if (process.env.SKIP_EXISTING && existsSync(file)) continue;
        try {
          await page.goto(`${BASE_URL}${shot.route}`, {waitUntil: 'networkidle', timeout: 90_000});
          if (shot.prepare) await shot.prepare(page);
          await snap(page, file);
        } catch (error) {
          console.error(`FAILED ${shot.route} @${viewport.name} ${theme}:`, error);
        }
      }
      await context.close();
    }
  }
}

/** The exam screen needs a paper of its own: start a full mock and walk it. */
async function photographExam(browser: Browser, outDir: string) {
  const live = await prisma.liveExam.findFirst({
    where: {state: 'LOBBY'},
    orderBy: {scheduledAt: 'desc'},
    select: {code: true},
  });
  const state = await sessionFor(browser, (c) => signIn(c, STUDENT));
  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      const context = await newContext(browser, viewport.width, viewport.height, theme, state);
      const page = await context.newPage();
      const name = (screen: string) => `${outDir}/${screen}-${viewport.name}-${theme}.jpg`;
      try {
        if (live) {
          await page.goto(`${BASE_URL}/s/live/${live.code}`, {waitUntil: 'load', timeout: 120_000});
          await snap(page, name('lobby'));
        }
        if (viewport.name === '390') {
          // Phones get the desktop-only page on every exam route (spec §10).
          await page.goto(`${BASE_URL}/s/tests`, {waitUntil: 'load', timeout: 120_000});
          const attempt = await prisma.attempt.findFirst({
            where: {user: {loginId: STUDENT.loginId}, status: 'IN_PROGRESS', liveExamId: null},
            orderBy: {startedAt: 'desc'},
            select: {id: true},
          });
          if (attempt) {
            await page.goto(`${BASE_URL}/s/exam/${attempt.id}`, {
              waitUntil: 'load',
              timeout: 120_000,
            });
            await snap(page, name('exam-phone'));
          }
        } else {
          await page.goto(`${BASE_URL}/s/tests`, {waitUntil: 'load', timeout: 120_000});
          await page.getByRole('button', {name: 'Start'}).first().click();
          await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 90_000});
          await snap(page, name('instructions'));
          await page.getByRole('checkbox', {name: 'I have read the instructions'}).click();
          await page.getByRole('button', {name: 'Start the paper'}).click();
          await page.getByRole('heading', {name: /^Question /}).waitFor();
          await page.getByRole('textbox', {name: 'Your answer'}).fill('<form>');
          await page.waitForTimeout(300);
          await snap(page, name('exam-q1'));
          await page.getByRole('button', {name: /^Q4 /}).click();
          await page.getByRole('heading', {name: 'Question 1'}).waitFor();
          await snap(page, name('exam-q4'));
          await page.getByRole('button', {name: /^Q8A /}).click();
          await page.getByRole('heading', {name: /Question 8A/}).waitFor();
          await snap(page, name('exam-q8'));
          await page.getByRole('button', {name: 'Submit paper'}).click();
          await page.getByRole('dialog').waitFor();
          await page.waitForTimeout(300);
          await snap(page, name('submit-dialog'));
        }
      } catch (error) {
        console.error(`FAILED exam @${viewport.name} ${theme}:`, error);
      }
      await context.close();
    }
  }
}

async function main() {
  const [area, phase, ...rest] = process.argv.slice(2);
  if (!area || !phase) throw new Error('usage: polish-shots <area> <phase> [/routes...]');
  const only = rest.filter((arg) => arg.startsWith('/'));
  const outDir = `design/polish/${area}/${phase}`;
  await mkdir(outDir, {recursive: true});

  const browser = await chromium.launch();
  const pick = (shots: Shot[]) =>
    only.length ? shots.filter((s) => only.includes(s.route.split('?')[0]!)) : shots;
  try {
    if (area === 'student') {
      await photographRoutes(browser, outDir, pick(await studentShots()), (c) =>
        signIn(c, STUDENT),
      );
    } else if (area === 'faculty') {
      await photographRoutes(browser, outDir, pick(await facultyShots()), (c) =>
        signIn(c, FACULTY),
      );
    } else if (area === 'admin') {
      await photographRoutes(browser, outDir, pick(adminShots()), signInSuperAdmin);
    } else if (area === 'exam') {
      await photographExam(browser, outDir);
    } else {
      throw new Error(`unknown area ${area}`);
    }
  } finally {
    await browser.close();
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
