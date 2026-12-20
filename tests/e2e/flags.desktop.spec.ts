import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {IntegrityType, LiveState, PubStatus} from '@prisma/client';
import {DEMO, db, signIn} from './helpers/auth';

/**
 * Integrity flags on every screen size (D-128): no sideways page scroll at
 * 1440, 1024, 768, 390 or 360; the right layout at each; on a phone a card
 * opens its timeline in a bottom sheet and the filters apply from a sheet;
 * and an axe check.
 */

test.describe.configure({mode: 'serial'});

const MARK = '[E2E-FLAGS]';
const EXAM = `${MARK} Unit test 3`;
const QUIET = `${MARK} Quiet exam`;
const STUDENT = 'Aarav Patil';
let examId = '';
let quietId = '';

async function cleanUp(): Promise<void> {
  const exams = await db().liveExam.findMany({where: {title: {startsWith: MARK}}});
  const attempts = await db().attempt.findMany({
    where: {liveExamId: {in: exams.map((exam) => exam.id)}},
  });
  await db().attempt.deleteMany({where: {id: {in: attempts.map((attempt) => attempt.id)}}});
  await db().liveExam.deleteMany({where: {id: {in: exams.map((exam) => exam.id)}}});
  await db().paper.deleteMany({where: {title: {startsWith: MARK}}});
}

test.beforeAll(async () => {
  await cleanUp();
  const faculty = await db().user.findUniqueOrThrow({where: {loginId: DEMO.faculty.loginId}});
  const stream = await db().stream.findUniqueOrThrow({where: {code: 'SCI'}});
  const paper = await db().paper.create({
    data: {
      title: `${MARK} Paper`,
      kind: 'LIVE',
      streamId: stream.id,
      totalMarks: 80,
      durationMin: 150,
      status: PubStatus.PUBLISHED,
      createdById: faculty.id,
    },
  });
  const make = (title: string, code: string) =>
    db().liveExam.create({
      data: {
        paperId: paper.id,
        code,
        title,
        batchIds: [],
        scheduledAt: new Date(),
        state: LiveState.ENDED,
        rules: {},
        createdById: faculty.id,
      },
    });
  examId = (await make(EXAM, 'FLG-0E2')).id;
  quietId = (await make(QUIET, 'FLG-1E2')).id;

  const events: Record<string, {type: IntegrityType; warning: boolean}[]> = {
    [DEMO.science.loginId]: [
      ...Array.from({length: 4}, () => ({type: IntegrityType.TAB_SWITCH, warning: true})),
      {type: IntegrityType.FULLSCREEN_EXIT, warning: true},
      {type: IntegrityType.COPY, warning: false},
    ],
    '2026SUJC01235': [{type: IntegrityType.WINDOW_BLUR, warning: true}],
  };
  let minute = 0;
  for (const [loginId, list] of Object.entries(events)) {
    const user = await db().user.findUniqueOrThrow({where: {loginId}});
    await db().attempt.create({
      data: {
        userId: user.id,
        paperId: paper.id,
        liveExamId: examId,
        shuffleSeed: 5,
        status: 'SUBMITTED',
        submittedAt: new Date(),
        events: {
          create: list.map((event) => ({
            type: event.type,
            countsAsWarning: event.warning,
            at: new Date(Date.UTC(2026, 11, 15, 4, 30 + (minute += 2))),
            durationMs: event.type === IntegrityType.FULLSCREEN_EXIT ? 12_000 : null,
          })),
        },
      },
    });
  }
});

test.afterAll(cleanUp);

async function noSidewaysScroll(page: Page): Promise<void> {
  const [scroll, inner] = (await page.evaluate(
    '[document.documentElement.scrollWidth, window.innerWidth]',
  )) as [number, number];
  expect(scroll, `page is ${scroll}px wide in a ${inner}px window`).toBeLessThanOrEqual(inner);
}

for (const width of [1440, 1024, 768, 390, 360]) {
  test(`at ${width}px the page never scrolls sideways and shows its layout`, async ({page}) => {
    await page.setViewportSize({width, height: width < 768 ? 800 : 900});
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(`/f/flags?exam=${examId}`);
    await expect(page.getByRole('heading', {name: 'Integrity flags', level: 1})).toBeVisible();

    if (width >= 1024) {
      const table = page.getByTestId('flags-table');
      await expect(table).toBeVisible();
      const row = table.getByRole('row').filter({hasText: STUDENT});
      await expect(row).toContainText('Switched tab × 4');
      await expect(row).toContainText('Left full screen × 1');
      await expect(page.getByTestId('flag-filters')).toBeVisible();
    } else if (width >= 768) {
      const table = page.getByTestId('flags-table-medium');
      await expect(table).toBeVisible();
      // The per-type breakdown is in the expandable row, not a column.
      await expect(table.getByText('Switched tab × 4')).toHaveCount(0);
      await table.getByRole('button', {name: `Expand ${STUDENT}`}).click();
      await expect(table.getByText('Switched tab × 4')).toBeVisible();
    } else {
      await expect(page.getByTestId('flag-cards')).toBeVisible();
      await expect(page.getByTestId('flag-filters')).toBeHidden();
      await expect(page.getByRole('button', {name: /^Filters/})).toBeVisible();
      const card = page.getByTestId('flag-card').filter({hasText: STUDENT});
      await expect(card).toContainText('6 flags');
      await expect(card).toContainText('Switched tab × 4');
      // Full-width, 44px actions.
      const action = card.getByRole('button', {name: 'Open timeline'});
      const box = (await action.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await noSidewaysScroll(page);
  });
}

test('on a phone a card opens its timeline in a bottom sheet, in India time', async ({page}) => {
  await page.setViewportSize({width: 390, height: 800});
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto(`/f/flags?exam=${examId}`);
  const timeline = page.getByTestId('flag-timeline');
  // A click before hydration opens nothing, so click until the sheet shows.
  await expect(async () => {
    await page
      .getByTestId('flag-card')
      .filter({hasText: STUDENT})
      .getByRole('button', {name: 'Open timeline'})
      .click();
    await expect(timeline).toBeVisible({timeout: 2_000});
  }).toPass({timeout: 30_000});
  await expect(timeline).toContainText('Times are India Standard Time.');
  // 04:32 UTC is 10:02 in Kolkata.
  await expect(timeline).toContainText('10:02');
  await expect(timeline.getByRole('listitem')).toHaveCount(6);
});

test('on a phone the filters apply from a sheet and show as removable chips', async ({page}) => {
  await page.setViewportSize({width: 390, height: 800});
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto(`/f/flags?exam=${examId}`);
  await expect(page.getByTestId('active-filters')).toContainText(EXAM);

  const sheet = page.getByRole('dialog', {name: 'Filters'});
  // Under load the first tap can land before the page is interactive.
  await expect(async () => {
    await page.getByRole('button', {name: /^Filters/}).click();
    await expect(sheet.getByRole('combobox', {name: 'What happened'})).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({timeout: 30_000});
  await sheet.getByRole('combobox', {name: 'What happened'}).click();
  await page.getByRole('option', {name: 'Left the window'}).click();
  await page.waitForURL(/type=WINDOW_BLUR/);
  await sheet.getByRole('button', {name: 'Show results'}).click();

  await expect(page.getByTestId('flag-card')).toHaveCount(1);
  await expect(page.getByTestId('flag-card')).not.toContainText(STUDENT);
  const chips = page.getByTestId('active-filters');
  await expect(chips).toContainText('Left the window');

  await chips.getByRole('button', {name: /Left the window/}).click();
  await page.waitForURL((url) => !url.search.includes('type='));
  await expect(page.getByTestId('flag-card')).toHaveCount(2);
});

test('one student’s flags, as the control room links them, with a removable chip', async ({
  page,
}) => {
  const aarav = await db().user.findUniqueOrThrow({where: {loginId: DEMO.science.loginId}});
  await page.setViewportSize({width: 1440, height: 900});
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto(`/f/flags?exam=${examId}&student=${aarav.id}`);

  const chips = page.getByTestId('scope-filters');
  await expect(chips).toContainText(`Student: ${STUDENT}`);
  const rows = page.getByTestId('flags-table').getByRole('row').filter({hasText: 'Switched'});
  await expect(rows).toHaveCount(1);

  await chips.getByRole('button', {name: /Student: /}).click();
  await page.waitForURL((url) => !url.search.includes('student='));
  await expect(page.getByTestId('flags-table').getByRole('row').filter({hasText: '×'})).toHaveCount(
    2,
  );
});

test('an exam with no flags says so', async ({page}) => {
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto(`/f/flags?exam=${quietId}`);
  await expect(page.getByText('No integrity flags for this exam')).toBeVisible();
});

for (const width of [1440, 390]) {
  test(`passes an axe check at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(`/f/flags?exam=${examId}`);
    await expect(page.getByRole('heading', {name: 'Integrity flags', level: 1})).toBeVisible();
    const results = await new AxeBuilder({page})
      .include('#astryx-app-shell-main')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(
      results.violations.map((violation) => `${violation.id}: ${violation.nodes.length}`),
    ).toEqual([]);
  });
}
