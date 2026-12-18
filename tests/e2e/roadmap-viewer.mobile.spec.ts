import {type Page, expect, test} from '@playwright/test';
import {DEMO, signIn} from './helpers/auth';

/**
 * Reading a roadmap on a phone (M10A §5, spec §1).
 *
 * The learning pages are meant to be usable on a phone — only the exam screen
 * is desktop-only — and a 1,700px poster on a 390px screen is the hardest
 * case the whole app has.
 *
 * Touches are dispatched through CDP rather than synthesised in the page, so
 * these are real touch points that the browser turns into pointer events the
 * same way a thumb does. Playwright has no two-finger gesture of its own, and
 * a pinch tested by faking the events it is supposed to produce would pass
 * whatever the code did.
 */

/**
 * Nothing the **viewer** draws may sit over the poster (R-1).
 *
 * Scoped to the viewer's own region, not the whole page. The app shell's
 * sticky header is chrome: on a phone the page scrolls and the poster passes
 * under it, the same as any page content, and a student scrolls back. What
 * R-1 is about is something that is over the poster *whatever* you do — a
 * floating toolbar, which is what the zoom controls used to be, parked in
 * the corner where every poster keeps its credits.
 *
 * Still a blanket check over every control inside that region rather than a
 * list of the ones we worried about: the next control somebody adds would
 * not be in a list.
 */
async function nothingOverThePoster(page: Page) {
  const viewer = page.getByTestId('roadmap-viewer');
  const stage = (await page.getByTestId('roadmap-stage').boundingBox())!;
  const controls = await viewer.getByRole('button').all();

  for (const control of controls) {
    const box = await control.boundingBox();
    if (!box) continue;
    const overlaps =
      box.x < stage.x + stage.width &&
      box.x + box.width > stage.x &&
      box.y < stage.y + stage.height &&
      box.y + box.height > stage.y;
    // Named by whatever it has: an icon-only control's text is empty, and
    // "" is over the poster tells nobody which control to go and look at.
    const name =
      (await control.textContent())?.trim() ||
      (await control.getAttribute('aria-label')) ||
      (await control.getAttribute('class')) ||
      '(unnamed)';
    expect(overlaps, `"${name}" is over the poster`).toBe(false);
  }
}

test.describe.configure({mode: 'serial'});
test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

async function openChapterOne(page: Page) {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);
  await expect(page.getByTestId('roadmap-stage')).toBeVisible();
}

/** The whiteboard's zoom, as the stage reports it. */
const zoomOf = async (page: Page) =>
  Number(await page.getByTestId('roadmap-stage').getAttribute('data-zoom'));

test('opens on the List, because the poster is a postage stamp at this width', async ({page}) => {
  test.slow();
  await openChapterOne(page);

  // The concept list is both the readable thing on a phone and how a student
  // finds the part worth zooming into.
  await expect(page.getByRole('radio', {name: 'List'})).toBeChecked();
  await expect(page.getByRole('button', {name: 'Picker input types', exact: true})).toBeVisible();
});

test('every control a thumb uses is at least 44px', async ({page}) => {
  test.slow();
  await openChapterOne(page);

  // Spec §5.4. Astryx's largest control is 36px, so the height comes from the
  // stylesheet — which means it is the kind of thing that silently stops
  // being true when somebody tidies the CSS.
  for (const name of ['Print this view', 'Print all', 'Zoom in', 'Zoom out', 'Fit']) {
    const box = await page.getByRole('button', {name, exact: true}).boundingBox();
    expect(box, name).not.toBeNull();
    expect(box!.height, `${name} is thumb-sized`).toBeGreaterThanOrEqual(44);
  }

  const concept = await page
    .getByRole('button', {name: 'Picker input types', exact: true})
    .boundingBox();
  expect(concept!.height, 'a concept row is thumb-sized').toBeGreaterThanOrEqual(44);
});

test('one finger pans and two fingers pinch', async ({page}) => {
  test.slow();
  await openChapterOne(page);
  await page.getByRole('radio', {name: 'Map'}).click();

  const stage = page.getByTestId('roadmap-stage');
  const box = (await stage.boundingBox())!;
  const midX = box.x + box.width / 2;
  const midY = box.y + box.height / 2;

  const cdp = await page.context().newCDPSession(page);
  const touch = async (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    points: {x: number; y: number}[],
  ) => {
    await cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((point, index) => ({...point, id: index})),
    });
    await page.waitForTimeout(60);
  };

  // One finger: the poster moves and the zoom does not.
  const startedAt = await stage.getAttribute('data-camera');
  const zoomBefore = await zoomOf(page);

  await touch('touchStart', [{x: midX, y: midY}]);
  await touch('touchMove', [{x: midX - 60, y: midY - 90}]);
  await touch('touchEnd', []);

  await expect.poll(() => stage.getAttribute('data-camera')).not.toBe(startedAt);
  expect(await zoomOf(page), 'a drag does not zoom').toBe(zoomBefore);

  // Two fingers moving apart: the poster gets bigger.
  const spread = 70;
  await touch('touchStart', [
    {x: midX - spread, y: midY},
    {x: midX + spread, y: midY},
  ]);
  await touch('touchMove', [
    {x: midX - spread * 2, y: midY},
    {x: midX + spread * 2, y: midY},
  ]);
  await touch('touchEnd', []);

  const zoomedIn = await zoomOf(page);
  expect(zoomedIn, 'pinching apart zooms in').toBeGreaterThan(zoomBefore);

  // And together: smaller again.
  await touch('touchStart', [
    {x: midX - spread * 2, y: midY},
    {x: midX + spread * 2, y: midY},
  ]);
  await touch('touchMove', [
    {x: midX - spread / 2, y: midY},
    {x: midX + spread / 2, y: midY},
  ]);
  await touch('touchEnd', []);

  expect(await zoomOf(page), 'pinching together zooms out').toBeLessThan(zoomedIn);

  // And the page itself never zoomed. A browser pinch here would leave a
  // student looking at a magnified toolbar with the map still too small.
  const pageScale = await page.evaluate(() => window.visualViewport?.scale ?? 1);
  expect(pageScale, 'the page did not zoom').toBe(1);
});

test('the whiteboard holds focus, and the frame is out of the tab order', async ({page}) => {
  test.slow();
  await openChapterOne(page);

  // Ctrl+ goes wherever focus is. If that is inside the cross-origin frame
  // it is the frame's key press and the browser zooms the page, which is
  // the one thing this screen must not do.
  const canvas = page.getByRole('application', {name: 'Roadmap canvas'});
  await expect(canvas).toBeVisible();
  await expect(canvas).toBeFocused();
  await expect(page.locator('iframe')).toHaveAttribute('tabindex', '-1');
});

test('the poster still loads, and the credits are never covered', async ({page}) => {
  test.slow();
  await openChapterOne(page);

  const poster = page.frameLocator('iframe');
  await expect(poster.locator('body')).toContainText('Advanced Web Designing', {timeout: 30_000});

  await page.getByRole('radio', {name: 'Map'}).click();
  await nothingOverThePoster(page);
});
