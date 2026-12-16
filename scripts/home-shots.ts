/**
 * Screenshots of the student Home for the redesign (D-121).
 *
 *   pnpm tsx scripts/home-shots.ts [outDir]
 *
 * A new student (no activity) and an active one, at 1440, 1024, 768 and 390
 * wide, light and dark (dark = colour-scheme forced; the app pins light,
 * D-04), with the notes closed and open — the rail on desktop, the drawer on
 * tablet, the bottom sheet on a phone. The active student's notes are put
 * straight into this browser's localStorage, as the app itself would.
 *
 * Also logs, per width, whether the page scrolls sideways.
 * Needs the dev server on BASE_URL (default http://127.0.0.1:3000).
 */
import {mkdir} from 'node:fs/promises';
import {type Browser, type BrowserContext, type Page, chromium} from '@playwright/test';
import {PrismaClient} from '@prisma/client';

if (!process.env.DATABASE_URL) process.loadEnvFile();

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';
const OUT = process.argv[2] ?? 'design/polish/home';
const WIDTHS = [1440, 1024, 768, 390] as const;
const THEMES = ['light', 'dark'] as const;
const STUDENTS = [
  {name: 'new', loginId: '2026SUJC02236', password: 'Kx7mP2qj'},
  {name: 'active', loginId: '2026SUJC01234', password: 'Kx7mP2qa'},
] as const;

const DARK_CSS = `[data-theme="light"]{color-scheme:dark !important}`;
const HIDE_DEV = `nextjs-portal{display:none !important}`;

function sampleNotes() {
  const now = Date.now();
  return [
    {
      id: 'n1',
      text: 'Revise PHP $_POST and $_GET with one example each',
      label: 'blue',
      status: 'todo',
      createdAt: now,
    },
    {id: 'n2', text: 'Ask about Q4 partial marks', label: 'purple', status: 'todo', createdAt: now},
    {
      id: 'n3',
      text: 'Chapter 3 events — practise 20 questions',
      label: 'green',
      status: 'doing',
      createdAt: now,
    },
    {id: 'n4', text: 'Full mock on Saturday', label: 'yellow', status: 'done', createdAt: now},
  ];
}

async function signIn(context: BrowserContext, loginId: string, password: string) {
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/login`, {waitUntil: 'load'});
  await page.getByRole('textbox', {name: /PRN or faculty ID/}).fill(loginId);
  await page.getByRole('textbox', {name: /^Password/}).fill(password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith('/login'), {timeout: 90_000}),
    page.getByRole('button', {name: 'Sign in', exact: true}).click(),
  ]);
  await page.close();
}

async function snap(page: Page, file: string, dark: boolean) {
  await page.addStyleTag({content: HIDE_DEV + (dark ? DARK_CSS : '')});
  await page.waitForTimeout(450);
  await page.screenshot({path: file, type: 'jpeg', quality: 72});
  console.log(file);
}

async function shoot(browser: Browser, prisma: PrismaClient) {
  for (const student of STUDENTS) {
    const user = await prisma.user.findUniqueOrThrow({where: {loginId: student.loginId}});
    const login = await browser.newContext();
    await signIn(login, student.loginId, student.password);
    const state = await login.storageState();
    await login.close();

    for (const width of WIDTHS) {
      for (const theme of THEMES) {
        const context = await browser.newContext({
          storageState: state,
          viewport: {width, height: width < 768 ? 844 : 900},
          locale: 'en-IN',
          timezoneId: 'Asia/Kolkata',
          reducedMotion: 'reduce',
          colorScheme: theme,
          isMobile: width < 768,
          hasTouch: width < 768,
        });
        const notes = student.name === 'active' ? sampleNotes() : [];
        await context.addInitScript(
          ([key, value]) => {
            try {
              if (value) window.localStorage.setItem(key, value);
              else window.localStorage.removeItem(key);
            } catch {
              // ignore
            }
          },
          [`lms.notes.v1.${user.id}`, notes.length ? JSON.stringify(notes) : ''] as const,
        );
        const page = await context.newPage();
        const base = `${OUT}/${student.name}-${width}-${theme}`;
        try {
          await page.goto(`${BASE_URL}/s`, {waitUntil: 'load', timeout: 120_000});
          await page.getByRole('heading', {level: 1}).waitFor();
          await page.waitForLoadState('networkidle', {timeout: 8_000}).catch(() => {});
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          if (overflow > 0) console.log(`  OVERFLOW ${overflow}px at ${width}`);
          await snap(page, `${base}-notes-closed.jpg`, theme === 'dark');

          if (width >= 1280) {
            await page.getByRole('button', {name: /^Open notes/}).click();
            await page.getByRole('complementary', {name: 'Notes'}).waitFor();
          } else if (width >= 768) {
            await page.getByRole('button', {name: /^Notes/}).click();
            await page.getByRole('dialog', {name: 'Notes'}).waitFor();
          } else {
            await page.getByRole('button', {name: /^Open notes/}).click();
            await page.getByRole('dialog', {name: 'Notes'}).waitFor();
          }
          await snap(page, `${base}-notes-open.jpg`, theme === 'dark');
          if (width >= 1280) {
            // Leave the rail as it was found: closed by default for the next run.
            await page.getByRole('button', {name: 'Close notes'}).click();
          }
        } catch (error) {
          console.error(`FAILED ${base}:`, error);
        }
        await context.close();
      }
    }
  }
}

async function main() {
  await mkdir(OUT, {recursive: true});
  const prisma = new PrismaClient();
  const browser = await chromium.launch();
  try {
    await shoot(browser, prisma);
  } finally {
    await browser.close();
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
