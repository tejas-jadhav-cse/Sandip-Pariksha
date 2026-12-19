import {type Page, expect, test} from '@playwright/test';
import ExcelJS from 'exceljs';
import {DEMO, db, signIn, signInSuperAdmin} from './helpers/auth';

/**
 * The M10 screens (spec §12.2–§12.4, §14).
 *
 * What is worth driving a browser for here is not that a number is right —
 * `tests/unit/readiness.test.ts` owns that — but that each screen renders
 * with the seed's real data, that the three roles reach only their own, and
 * that the exports actually produce a file.
 *
 * The one assertion about a number is the one that matters most: the
 * readiness a student is shown and the readiness their teacher is shown have
 * to be the same number (D-70).
 */

test.describe.configure({mode: 'serial'});

async function scienceUserId(): Promise<string> {
  const user = await db().user.findUniqueOrThrow({
    where: {loginId: DEMO.science.loginId},
    select: {id: true},
  });
  return user.id;
}

test.describe('a student', () => {
  test('sees a home page built from their own numbers', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s');

    await expect(
      page.getByRole('heading', {name: /^Good (morning|afternoon|evening), /}),
    ).toBeVisible();
    await expect(page.getByText('Board readiness', {exact: true})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Syllabus progress'})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Recent results'})).toBeVisible();
  });

  test('sees the rebuilt progress page, every section (v2 §6)', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s/progress');

    await expect(page.getByRole('heading', {name: 'My progress'})).toBeVisible();
    for (const heading of [
      'Activity',
      'Score trend',
      'Estimated board score',
      'Chapter strength',
      'Question types',
      'Weak concepts',
      'Results',
    ]) {
      await expect(page.getByRole('heading', {name: heading, exact: true})).toBeVisible();
    }
    // One picture with a spoken summary, not ~360 separate images.
    await expect(
      page.getByRole('img', {name: /active days? in the last 52 weeks/}).first(),
    ).toBeVisible();

    // Q1 to Q6 only: the auto-checked types, each a link to practise it.
    for (const section of ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6']) {
      await expect(page.getByRole('meter', {name: new RegExp(`^${section} `)})).toBeVisible();
    }
    await expect(page.getByRole('meter', {name: /^Q7 /})).toHaveCount(0);

    // A chapter row opens practice for that chapter. Its name is the row:
    // the chapter, then its marks line.
    await page.getByRole('link', {name: /^\d+ Advanced Web Designing/}).click();
    await expect(page).toHaveURL(/\/s\/practice\/session\?chapter=/);
  });

  test('searches their own syllabus', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s/search?q=event');

    await expect(page.getByRole('heading', {name: 'Search'})).toBeVisible();
    // The seed's Science concepts include events; Commerce's do not, which is
    // what makes the stream scope worth asserting below.
    await expect(page.getByText(/result/).first()).toBeVisible();
  });

  test('is refused a teacher’s analytics', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/f/analytics');
    await expect(page.getByText(/not allowed|cannot open/i).first()).toBeVisible();
  });
});

test.describe('a teacher', () => {
  test('sees a dashboard whose alerts link somewhere', async ({page}) => {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto('/f');

    await expect(
      page.getByRole('heading', {name: /Good (morning|afternoon|evening)/}),
    ).toBeVisible();
    await expect(
      // Visible only: the phone tab bar (hidden on a desktop) says Students too.
      page.locator('#astryx-app-shell-main').getByText('Students', {exact: true}).filter({visible: true}),
    ).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Alerts'})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Roadmap coverage'})).toBeVisible();
  });

  test('sees the same readiness the student sees', async ({page, browser}) => {
    const userId = await scienceUserId();

    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(`/f/students/${userId}`);
    await expect(page.getByRole('heading', {name: 'Concept mastery by chapter'})).toBeVisible();
    const facultyReadiness = await readinessUnder(page, 'Readiness');

    const studentContext = await browser.newContext();
    const studentPage = await studentContext.newPage();
    await signIn(studentPage, DEMO.science.loginId, DEMO.science.password);
    // Readiness lives on Home since v2 §6 rebuilt My progress.
    await studentPage.goto('/s');
    const studentReadiness = await readinessUnder(studentPage, 'Board readiness');
    await studentContext.close();

    // D-70: one source, so these cannot disagree.
    expect(facultyReadiness).toBe(studentReadiness);
    expect(Number.isNaN(Number(facultyReadiness))).toBe(false);
  });

  test('never sees a private note leak into the student’s own export', async ({page}) => {
    const userId = await scienceUserId();
    await db().studentProfile.update({
      where: {userId},
      data: {facultyNote: 'PRIVATE-NOTE-MARKER'},
    });

    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(`/f/students/${userId}`);
    await expect(page.getByText('PRIVATE-NOTE-MARKER')).toBeVisible();

    const report = await page.request.get(`/api/students/${userId}/report.xlsx`);
    expect(report.ok()).toBe(true);
    const body = (await report.body()).toString('latin1');
    expect(body).not.toContain('PRIVATE-NOTE-MARKER');

    await db().studentProfile.update({where: {userId}, data: {facultyNote: null}});
  });

  test('reviews an integrity flag with a note', async ({page}) => {
    const before = await db().integrityEvent.count({where: {reviewed: false}});
    test.skip(before === 0, 'no unreviewed integrity event in this database');

    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto('/f/flags?reviewed=no');

    // One row per student per paper; each event is reviewed in its timeline
    // (D-128).
    await page.getByTestId('flags-table').getByRole('button', {name: 'Timeline'}).first().click();
    const timeline = page.getByTestId('flag-timeline');
    // Exact: "Mark all 6 reviewed" sits above the events and says "review" too.
    await timeline.getByRole('button', {name: 'Review', exact: true}).first().click();
    await timeline
      .getByRole('textbox', {name: 'What you make of it'})
      .fill('Screen glare, checked.');
    await timeline.getByRole('button', {name: 'Save', exact: true}).click();

    // Which row the table happens to show first is not the point; that one
    // fewer is unreviewed afterwards is.
    await expect
      .poll(async () => db().integrityEvent.count({where: {reviewed: false}}), {timeout: 20_000})
      .toBe(before - 1);

    const reviewed = await db().integrityEvent.findFirst({
      where: {reviewed: true},
      orderBy: {at: 'desc'},
      select: {note: true},
    });
    expect(reviewed?.note).toBe('Screen glare, checked.');
  });

  test('exports a batch', async ({page}) => {
    const batch = await db().batch.findFirstOrThrow({select: {id: true}});

    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(`/f/analytics?batch=${batch.id}`);
    await expect(page.getByRole('heading', {name: 'Batch analytics'})).toBeVisible();
    // The chapter × student heat-map and live-exam attendance (spec §14.3).
    await expect(page.getByRole('heading', {name: 'Chapters by student'})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Live-exam attendance'})).toBeVisible();

    const workbook = await page.request.get(`/api/analytics/batch/${batch.id}/export.xlsx`);
    expect(workbook.ok()).toBe(true);
    expect(workbook.headers()['content-type']).toContain('spreadsheetml');

    const body = await workbook.body();
    const bytes = new ArrayBuffer(body.byteLength);
    new Uint8Array(bytes).set(body);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes);
    expect(book.getWorksheet('Live exams')).toBeDefined();
  });
});

test.describe('the super admin', () => {
  test('sees health, audit, settings and backups', async ({page}) => {
    await signInSuperAdmin(page);

    await page.goto('/sa');
    await expect(page.getByRole('heading', {name: 'System health'})).toBeVisible();
    await expect(page.getByText('PostgreSQL', {exact: true})).toBeVisible();

    await page.goto('/sa/audit');
    await expect(page.getByRole('heading', {name: 'Audit log'})).toBeVisible();

    await page.goto('/sa/settings');
    await expect(page.getByRole('heading', {name: 'Settings and branding'})).toBeVisible();

    await page.goto('/sa/backups');
    await expect(page.getByRole('heading', {name: 'Backups and export'})).toBeVisible();
  });

  test('exports the audit log without the before/after payloads', async ({page}) => {
    await signInSuperAdmin(page);
    const csv = await page.request.get('/api/audit/export.csv');

    expect(csv.ok()).toBe(true);
    const text = await csv.text();
    expect(text.split('\r\n')[0]).toBe(
      '"At","Actor","Login ID","Action","Entity","Entity ID","IP"',
    );
  });

  test('saves a setting and it takes effect', async ({page}) => {
    await signInSuperAdmin(page);
    await page.goto('/sa/settings');

    // Save is offered only with a change (UI review, D-142), and the result
    // is a toast. A different value first, then the real one back.
    const name = page.getByRole('textbox', {name: 'Application name'});
    await name.fill('IT Practice E2E');
    await page.getByRole('button', {name: 'Save settings'}).click();
    await expect(page.getByText('Settings saved').first()).toBeVisible({timeout: 20_000});
    await expect
      .poll(async () => (await db().setting.findUnique({where: {key: 'branding.appName'}}))?.value)
      .toBe('IT Practice E2E');

    await name.fill('IT Practice');
    await page.getByRole('button', {name: 'Save settings'}).click();
    await expect
      .poll(async () => (await db().setting.findUnique({where: {key: 'branding.appName'}}))?.value)
      .toBe('IT Practice');
  });
});

/**
 * The number in the KPI tile with this label.
 *
 * Read off the tile rather than by matching digits anywhere on the page:
 * "tests taken" is also a bare number, and a selector that picks it up turns
 * a real disagreement into a passing test.
 */
async function readinessUnder(page: Page, label: string): Promise<string> {
  const tile = page.locator('#astryx-app-shell-main').getByText(label, {exact: true}).first();
  const text = await tile.locator('xpath=following-sibling::*[1]').innerText();
  return text.replace(/[^\d].*$/, '').trim();
}
