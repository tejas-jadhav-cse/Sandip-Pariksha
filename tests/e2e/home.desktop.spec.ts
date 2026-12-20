import AxeBuilder from '@axe-core/playwright';
import {type Locator, type Page, type Request, expect, test} from '@playwright/test';
import {kolkataDay} from '../../lib/analytics/countdown';
import {DEMO, db, signIn, signInSuperAdmin, signOut} from './helpers/auth';

/**
 * The redesigned student Home (D-121): the board-exam countdown, the
 * quick-start bento and the browser-only notes rail.
 *
 * Desktop (1280 wide), where the notes live in the rail beside Home.
 */

test.describe.configure({mode: 'serial'});

/** A `YYYY-MM-DD` that is `days` after today in Kolkata. */
function dayFromToday(days: number): string {
  const [y, m, d] = kolkataDay(new Date()).split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

async function setExamDate(page: Page, value: string): Promise<void> {
  await page.goto('/sa/settings');
  // A fill before hydration sets the DOM but not React's state, and the save
  // then sends the old date. The form is ready once the page is quiet.
  await page.waitForLoadState('networkidle');
  // The text box itself: the DateInput's calendar button carries the label too.
  // The first labelled element is the text box; the calendar button after
  // it carries the label too.
  const field = page.getByLabel('HSC IT exam date').first();
  if (value) {
    await field.fill(value);
  } else {
    // Filling '' does not empty the date field; select, delete, move on.
    await field.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Tab');
  }
  const save = page.getByRole('button', {name: 'Save settings'});
  // Save is offered only with a change (D-142): the same date needs no save.
  if (await save.isDisabled()) return;
  await save.click();
  await expect(page.getByText('Settings saved').first()).toBeVisible({timeout: 20_000});
}

test.describe('the board exam countdown', () => {
  let original = '';

  test.beforeAll(async () => {
    const row = await db().setting.findUnique({where: {key: 'board.examDate'}});
    original = typeof row?.value === 'string' ? row.value : '';
  });

  test.afterAll(async ({browser}) => {
    const page = await browser.newPage();
    await signInSuperAdmin(page);
    await setExamDate(page, original);
    await page.close();
  });

  test('is hidden without a date, counts days with one, and wishes luck on the day', async ({
    page,
    browser,
  }) => {
    test.slow(); // three settings saves and three student visits
    const student = await browser.newPage();
    await signIn(student, DEMO.science.loginId, DEMO.science.password);
    await signInSuperAdmin(page);

    await setExamDate(page, '');
    await student.goto('/s');
    await expect(student.getByRole('heading', {level: 1})).toBeVisible();
    await expect(student.getByText(/HSC board exam/)).toHaveCount(0);

    await setExamDate(page, dayFromToday(68));
    await student.goto('/s');
    await expect(student.getByText('68 days to your HSC board exam')).toBeVisible();

    await setExamDate(page, dayFromToday(0));
    await student.goto('/s');
    await expect(student.getByText('Your HSC board exam is today — all the best!')).toBeVisible();

    // A date that has gone by shows nothing at all.
    await setExamDate(page, dayFromToday(-1));
    await student.goto('/s');
    await expect(student.getByText(/HSC board exam/)).toHaveCount(0);
    await student.close();
  });
});

test.describe('quick start', () => {
  test.beforeEach(async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
  });

  test('each tile opens its page', async ({page}) => {
    for (const [name, url] of [
      ['Practise a chapter', /\/s\/practice$/],
      ['Take a mock test', /\/s\/tests$/],
      ['Open roadmaps', /\/s\/roadmap$/],
    ] as const) {
      await page.goto('/s');
      // Each tile is an Astryx ClickableCard: its link is a hidden anchor for
      // keyboards and screen readers, and a pointer clicks the card (D-137).
      await expect(page.getByRole('link', {name, exact: true})).toHaveCount(1);
      // The card's pointer click is a script handler: before hydration it
      // does nothing, so click until the page changes.
      await expect(async () => {
        if (/\/s$/.test(page.url())) {
          await page.getByRole('heading', {name, exact: true, level: 3}).click();
        }
        await expect(page).toHaveURL(url, {timeout: 5_000});
      }).toPass({timeout: 30_000});
    }
  });

  test('a chapter chip starts practice for that chapter', async ({page}) => {
    await page.goto('/s');
    const chips = page.getByRole('navigation', {name: 'Start a chapter'});
    await expect(chips.getByRole('link')).toHaveCount(6);
    // The chip shows the number; its name (and tooltip) is the chapter.
    await chips.getByRole('link', {name: 'Practise chapter 3: Advanced JavaScript'}).click();
    await expect(page).toHaveURL(/\/s\/practice\/session\?chapter=SCI-3$/);
  });
});

// --- Notes -------------------------------------------------------------------

function group(page: Page, name: 'To do' | 'Doing' | 'Done'): Locator {
  return page.getByRole('region', {name, exact: true});
}

/**
 * The open rail. The drawer and the phone sheet keep their own (closed, hidden)
 * copy of the board mounted, so a page-wide text lookup finds several.
 */
function rail(page: Page): Locator {
  return page.getByRole('complementary', {name: 'Notes'});
}

function card(page: Page, text: string): Locator {
  return page
    .getByRole('complementary', {name: 'Notes'})
    .getByRole('listitem')
    .filter({hasText: text});
}

/**
 * Opens the rail unless it is already open. Waits for the settled state
 * first: the rail is remembered per student, and nothing is drawn until the
 * provider has read it.
 */
async function ensureRailOpen(page: Page): Promise<void> {
  const strip = page.getByRole('button', {name: /^Open notes/});
  await expect(rail(page).or(strip)).toBeVisible();
  if (await strip.isVisible()) await openRail(page);
}

async function openRail(page: Page): Promise<void> {
  await page.getByRole('button', {name: /^Open notes/}).click();
  await expect(page.getByRole('complementary', {name: 'Notes'})).toBeVisible();
}

async function addNote(page: Page, text: string): Promise<void> {
  const input = page.getByRole('textbox', {name: 'Add a note'});
  await input.fill(text);
  await input.press('Enter');
  await expect(group(page, 'To do').getByText(text, {exact: true})).toBeVisible();
}

test.describe('notes', () => {
  test('open by default, hide and reopen, then are added, edited, moved, deleted and cleared — all in the browser', async ({
    page,
  }) => {
    test.slow();
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s');
    // Start from nothing, whatever an earlier run left in this browser.
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('lms.notes.')) localStorage.removeItem(key);
      }
    });
    await page.reload();

    // Open by default; hiding leaves one corner button that reopens it.
    await expect(rail(page)).toBeVisible();
    await page.getByRole('button', {name: 'Close notes'}).click();
    await expect(page.getByRole('complementary', {name: 'Notes'})).toHaveCount(0);
    await openRail(page);
    await expect(
      rail(page).getByText('Jot down what to revise, doubts to ask, or tasks for today.'),
    ).toBeVisible();
    await expect(
      rail(page).getByText('Notes are temporary and saved only on this device.'),
    ).toBeVisible();

    // From here on, nothing about notes may reach the network.
    const requests: Request[] = [];
    const listen = (request: Request) => requests.push(request);
    page.on('request', listen);

    await addNote(page, 'Revise PHP forms');
    await addNote(page, 'Ask about Q4 partial marks');
    await addNote(page, 'Practise chapter 3 events');

    // Edit inline.
    await card(page, 'Ask about Q4')
      .getByRole('button', {name: /^Edit note: /})
      .click();
    const editor = page.getByRole('textbox', {name: 'Note text'});
    await editor.fill('Ask sir about Q4 partial marks');
    await editor.press('Enter');
    await expect(card(page, 'Ask sir about Q4 partial marks')).toBeVisible();

    // Move by keyboard: the "Move or label" menu.
    const menu = card(page, 'Revise PHP forms').getByRole('button', {name: /^Move or label: /});
    await menu.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', {name: 'Move to Done'}).click();
    await expect(group(page, 'Done').getByText('Revise PHP forms', {exact: true})).toBeVisible();

    // Move by dragging into Doing.
    const source = card(page, 'Practise chapter 3 events');
    const from = (await source.boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + 12);
    await page.mouse.down();
    await page.mouse.move(from.x + 24, from.y + 30, {steps: 4});
    // Measured once the drag has started: the source group opens a drop slot
    // and grows, which moves Doing down — a person aims where it is now.
    const to = (await group(page, 'Doing').boundingBox())!;
    await page.mouse.move(to.x + to.width / 2, to.y + to.height - 8, {steps: 12});
    await page.mouse.up();
    await expect(
      group(page, 'Doing').getByText('Practise chapter 3 events', {exact: true}),
    ).toBeVisible();

    // Reorder inside a group by keyboard.
    await addNote(page, 'Second to do');
    await card(page, 'Second to do')
      .getByRole('button', {name: /^Move or label: /})
      .click();
    await page.getByRole('menuitem', {name: 'Move down'}).click();
    await expect(group(page, 'To do').getByRole('listitem').first()).toContainText('Ask sir');

    // Delete, then Undo from the toast.
    await card(page, 'Second to do').getByRole('button', {name: 'Delete note'}).click();
    await expect(card(page, 'Second to do')).toHaveCount(0);
    await page.getByRole('button', {name: 'Undo'}).click();
    await expect(card(page, 'Second to do')).toBeVisible();

    // Nothing so far reached the network. Checked before the reload, which is
    // the test's own navigation and fetches the page as any reload does.
    expect(
      requests.filter((request) => !isDevServerNoise(request)).map((request) => request.url()),
    ).toEqual([]);
    page.off('request', listen);

    // Survives a reload on the same browser.
    await page.reload();
    await expect(page.getByRole('complementary', {name: 'Notes'})).toBeVisible(); // remembered open
    await expect(group(page, 'Done').getByText('Revise PHP forms', {exact: true})).toBeVisible();
    await expect(
      group(page, 'Doing').getByText('Practise chapter 3 events', {exact: true}),
    ).toBeVisible();

    // Clear done, after a confirmation — and still nothing over the network.
    requests.length = 0;
    page.on('request', listen);
    await page.getByRole('button', {name: 'Clear done'}).click();
    await page.getByRole('alertdialog').getByRole('button', {name: 'Clear done'}).click();
    await expect(group(page, 'Done').getByRole('listitem')).toHaveCount(0);

    const noteRequests = requests.filter((request) => !isDevServerNoise(request));
    expect(noteRequests.map((request) => request.url())).toEqual([]);
    page.off('request', listen);

    // Clear all, after a confirmation, from the rail's menu.
    await page.getByRole('button', {name: 'Notes options'}).click();
    await page.getByRole('menuitem', {name: 'Clear all notes'}).click();
    await page.getByRole('alertdialog').getByRole('button', {name: 'Clear all notes'}).click();
    await expect(
      rail(page).getByText('Jot down what to revise, doubts to ask, or tasks for today.'),
    ).toBeVisible();
  });

  test('belong to one student on a shared browser', async ({page}) => {
    test.slow();
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s');
    await ensureRailOpen(page);
    await addNote(page, 'Aarav only: revise ERP');

    // Sign out keeps the notes; another student on this browser sees none.
    await signOut(page);
    await signIn(page, DEMO.commerce.loginId, DEMO.commerce.password);
    await page.goto('/s');
    await ensureRailOpen(page);
    await expect(page.getByText('Aarav only: revise ERP')).toHaveCount(0);

    await signOut(page);
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s');
    await ensureRailOpen(page);
    await expect(
      group(page, 'To do').getByText('Aarav only: revise ERP', {exact: true}),
    ).toBeVisible();
  });
});

test.describe('accessibility', () => {
  test('Home passes an axe check, with the notes rail closed and open', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();

    const axe = () =>
      new AxeBuilder({page})
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        // The dev server's own overlay is not part of the app.
        .exclude('nextjs-portal')
        .analyze();

    expect((await axe()).violations).toEqual([]);
    await ensureRailOpen(page);
    expect((await axe()).violations).toEqual([]);
  });
});

/**
 * Requests `next dev` makes on its own (hot reload, error overlay). They are
 * not the app, and a production build has none of them.
 */
function isDevServerNoise(request: Request): boolean {
  const url = request.url();
  return url.includes('/_next/webpack-hmr') || url.includes('__nextjs');
}
