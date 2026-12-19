import {expect, test} from '@playwright/test';
import {DEMO, db, signIn, signOut} from './helpers/auth';

/**
 * Reading a roadmap (M10A §5).
 *
 * The things worth pinning here are the ones that would fail quietly:
 *
 *   - the poster **actually loads**. It comes from another origin behind a
 *     ticket, through a sandbox that allows scripts and nothing else, and any
 *     one of those going wrong leaves an empty white rectangle that looks
 *     like a slow network rather than a broken page;
 *   - the sandbox stays narrow. `allow-same-origin` next to `allow-scripts`
 *     would hand a teacher's uploaded HTML the keys to this document;
 *   - the credits are never covered (R-1);
 *   - nothing is recorded. No progress, no "last opened" — the whole point of
 *     the simplified M10A.
 */

test.describe.configure({mode: 'serial'});

test('a student opens a chapter roadmap and the poster loads', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);

  await page.goto('/s/roadmap');
  await expect(page.getByRole('heading', {name: 'Syllabus & roadmaps', level: 1})).toBeVisible();

  // The complete map first, then chapters in syllabus order.
  // The card's heading is the chapter's own name; "Chapter 3" is the eyebrow
  // above it, so the two are not said twice on one card.
  const titles = await page.locator('h3').allTextContents();
  expect(titles[0]).toBe('Complete syllabus');
  expect(titles[1]).toBe('Advanced Web Designing');
  expect(titles).toHaveLength(7);

  // A ClickableCard (D-137): a pointer clicks the card, here on its title.
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  const frame = page.locator('iframe');
  await expect(frame).toBeVisible();

  // Scripts only. Anything else here is a security bug, not a style one.
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');

  // The poster is the uploaded HTML, and it really rendered: its own title is
  // in there, which only happens if the ticket, the origin and the sandbox
  // all worked.
  const poster = page.frameLocator('iframe');
  await expect(poster.locator('body')).toContainText('Advanced Web Designing', {
    timeout: 30_000,
  });

  // R-1: nothing the viewer draws sits over the poster. The credits are at
  // its very foot, so a floating control is a violation as soon as a student
  // pans to the bottom — the zoom toolbar used to be exactly that.
  //
  // The viewer's own region, not the page: the app shell's sticky header is
  // chrome that content scrolls under, which is a different thing.
  const stage = (await page.getByTestId('roadmap-stage').boundingBox())!;
  for (const control of await page.getByTestId('roadmap-viewer').getByRole('button').all()) {
    const box = await control.boundingBox();
    if (!box) continue;
    const overlaps =
      box.x < stage.x + stage.width &&
      box.x + box.width > stage.x &&
      box.y < stage.y + stage.height &&
      box.y + box.height > stage.y;
    expect(overlaps, `"${(await control.textContent())?.trim()}" is over the poster`).toBe(false);
  }
});

test('the concept list moves the map, and the poster is never redrawn', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  const stage = page.getByTestId('roadmap-stage');
  await expect(stage).toBeVisible();
  const before = await stage.getAttribute('data-camera');

  await page.getByRole('radio', {name: 'List'}).click();
  await page.getByRole('button', {name: 'Picker input types', exact: true}).click();

  // Clicking a concept moves the whiteboard. It does not open a panel, mark
  // anything, or change the poster — M10A's whole simplification.
  await expect
    .poll(async () => stage.getAttribute('data-camera'), {timeout: 5_000})
    .not.toBe(before);
});

test('search finds a concept and lands on it', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  const stage = page.getByTestId('roadmap-stage');
  const before = await stage.getAttribute('data-camera');

  await page.getByRole('radio', {name: 'List'}).click();
  await page.getByRole('searchbox').fill('datetime-local');

  const hit = page.getByRole('button', {name: /datetime-local/}).first();
  await expect(hit).toBeVisible();
  await hit.click();

  await expect
    .poll(async () => stage.getAttribute('data-camera'), {timeout: 5_000})
    .not.toBe(before);
});

test('a student of another course cannot open this roadmap', async ({page}) => {
  test.slow();
  // A Science roadmap, opened by the Commerce student. Nothing about a poster
  // is secret, but content is scoped by subject everywhere else (D-89) and an
  // id in a URL is guessable.
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);
  const scienceUrl = page.url();

  await signOut(page);

  await signIn(page, DEMO.commerce.loginId, DEMO.commerce.password);
  const response = await page.goto(scienceUrl);
  expect(response?.status()).toBe(404);
});

test('the three print actions each hand back a PDF', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);
  const assetId = page.url().split('/').pop()!;

  const isPdf = async (url: string) => {
    const response = await page.request.get(url);
    expect(response.status(), url).toBe(200);
    expect(response.headers()['content-type']).toContain('application/pdf');
    return Buffer.from(await response.body());
  };

  // The whole poster, both ways.
  expect((await isPdf(`/api/roadmaps/${assetId}/file?as=download`)).subarray(0, 5).toString()).toBe(
    '%PDF-',
  );
  expect((await isPdf(`/api/roadmaps/${assetId}/file?as=print`)).subarray(0, 5).toString()).toBe(
    '%PDF-',
  );

  // And the region a student has on screen — the main action. The sheet
  // turns to suit the shape asked for, so a wide selection is landscape and
  // a tall one is portrait; otherwise half the paper is wasted.
  const wide = await isPdf(`/api/roadmaps/${assetId}/print?x=250&y=250&w=1200&h=600`);
  const tall = await isPdf(`/api/roadmaps/${assetId}/print?x=250&y=400&w=500&h=1400`);

  const {PDFDocument} = await import('pdf-lib');
  const sizeOf = async (bytes: Buffer) => {
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount(), 'one sheet, always').toBe(1);
    const {width, height} = pdf.getPage(0).getSize();
    return width > height ? 'landscape' : 'portrait';
  };
  expect(await sizeOf(wide)).toBe('landscape');
  expect(await sizeOf(tall)).toBe('portrait');

  // A rectangle that runs off the poster is clamped, not an error: a student
  // can pan past the edge, and whatever their window covered is what arrives.
  const past = await page.request.get(`/api/roadmaps/${assetId}/print?x=1600&y=7700&w=9000&h=9000`);
  expect(past.status()).toBe(200);

  // Nonsense is refused rather than guessed at.
  expect((await page.request.get(`/api/roadmaps/${assetId}/print?x=0&y=0`)).status()).toBe(400);
});

test('another course cannot fetch this roadmap’s files', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);
  const assetId = page.url().split('/').pop()!;

  await signOut(page);
  await signIn(page, DEMO.commerce.loginId, DEMO.commerce.password);

  // Scoped the same way the page is: the PDFs are not secret, but "anyone
  // with the link" is not a rule anybody chose (D-33, D-89).
  expect((await page.request.get(`/api/roadmaps/${assetId}/file?as=print`)).status()).toBe(404);
  expect(
    (await page.request.get(`/api/roadmaps/${assetId}/print?x=0&y=0&w=400&h=400`)).status(),
  ).toBe(404);
});

test('a zoom gesture zooms the roadmap and never the page', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  const stage = page.getByTestId('roadmap-stage');
  await expect(stage).toBeVisible();

  // The header is the control: if the browser zoomed the page instead, every
  // one of these would have moved too.
  const header = page.getByRole('heading', {level: 1});
  const before = (await header.boundingBox())!;
  const zoomBefore = Number(await stage.getAttribute('data-zoom'));

  const box = (await stage.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');

  await expect
    .poll(async () => Number(await stage.getAttribute('data-zoom')))
    .toBeGreaterThan(zoomBefore);
  const afterWheel = (await header.boundingBox())!;
  expect(Math.round(afterWheel.width), 'the page did not zoom').toBe(Math.round(before.width));

  // Ctrl+plus, Ctrl+minus, Ctrl+0.
  const zoomed = Number(await stage.getAttribute('data-zoom'));
  await page.keyboard.press('Control+Equal');
  await expect
    .poll(async () => Number(await stage.getAttribute('data-zoom')))
    .toBeGreaterThan(zoomed);

  const higher = Number(await stage.getAttribute('data-zoom'));
  await page.keyboard.press('Control+Minus');
  await expect.poll(async () => Number(await stage.getAttribute('data-zoom'))).toBeLessThan(higher);

  // Ctrl+0 is Fit width, not 100%. Measured by pressing the Width button
  // first and checking the key returns to exactly that.
  await page.getByRole('button', {name: 'Width', exact: true}).click();
  const fitWidth = Number(await stage.getAttribute('data-zoom'));
  expect(fitWidth).toBeGreaterThan(0);

  await page.keyboard.press('Control+Equal');
  await expect
    .poll(async () => Number(await stage.getAttribute('data-zoom')))
    .toBeGreaterThan(fitWidth);

  await page.keyboard.press('Control+Digit0');
  await expect.poll(async () => Number(await stage.getAttribute('data-zoom'))).toBe(fitWidth);

  const afterKeys = (await header.boundingBox())!;
  expect(Math.round(afterKeys.width), 'still no page zoom').toBe(Math.round(before.width));
});

test('every other page keeps the browser’s own zoom', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/progress');
  await expect(page.getByRole('heading', {name: 'My progress'})).toBeVisible();

  // Page zoom is an accessibility feature. The roadmap is the one screen
  // where the gesture means something else, and nothing may leak off it.
  const prevented = await page.evaluate(() => {
    const event = new WheelEvent('wheel', {
      deltaY: -200,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
});

test('the jump strip says where you are, and moves you', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  const strip = page.getByRole('navigation', {name: 'Roadmaps in this subject'});
  await expect(strip).toBeVisible();
  await expect(page.getByText('Jump to')).toBeVisible();

  // The open one is spelled out. A strip of identical circles is a
  // pagination control; naming the current chapter makes it a place.
  const current = strip.locator('[aria-current="page"]');
  await expect(current).toHaveCount(1);
  await expect(current).toContainText('Chapter 1');
  await expect(current).toHaveAttribute('aria-label', 'Chapter 1 · Advanced Web Designing');

  // The rest are numbers, and the complete map is an icon — but each one
  // still says its full name to a screen reader and on hover.
  const three = strip.getByRole('link', {name: 'Chapter 3 · Advanced JavaScript'});
  await expect(three).toHaveText('3');
  await expect(strip.getByRole('link', {name: 'Complete syllabus'})).toBeVisible();

  await three.click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  const movedTo = page
    .getByRole('navigation', {name: 'Roadmaps in this subject'})
    .locator('[aria-current="page"]');
  await expect(movedTo).toContainText('Chapter 3');
  await expect(page.getByRole('heading', {level: 1})).toContainText('Chapter 3');
});

test('the way back is a button, and a real link', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  // A link rendered as a button, not a button that navigates: middle-click,
  // Ctrl-click and "open in new tab" all have to keep working.
  // Scoped to the back link: the sidebar's menu item has the same name.
  const back = page.getByTestId('back-button').getByRole('link', {name: 'Syllabus & roadmaps'});
  await expect(back).toBeVisible();
  await expect(back).toHaveAttribute('href', '/s/roadmap');

  // And it is the only way back on the page — no leftover text link.
  await expect(page.getByText('← Syllabus & roadmaps')).toHaveCount(0);

  await back.click();
  await page.waitForURL(/\/s\/roadmap$/);
  await expect(page.getByRole('heading', {name: 'Syllabus & roadmaps', level: 1})).toBeVisible();
});

test('the index shows each chapter’s board marks, from the blueprint', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');

  // XII Science, from the blueprint — never hard-coded (spec §0.3). The
  // numbers are the board's and differ between Science and Commerce.
  const cards = page.getByRole('listitem');
  for (const [chapter, marks] of [
    ['Chapter 1', '20 marks'],
    ['Chapter 2', '10 marks'],
    ['Chapter 3', '15 marks'],
    ['Chapter 4', '10 marks'],
    ['Chapter 5', '15 marks'],
    ['Chapter 6', '10 marks'],
  ] as const) {
    await expect(cards.filter({hasText: chapter})).toContainText(marks);
  }

  // And the six add up to the paper the complete map is chipped with.
  await expect(cards.first()).toContainText('80 marks · full paper');

  // The chapter's number is the eyebrow and its name the heading, so no card
  // says "Chapter 3" twice.
  const third = cards.filter({hasText: 'Chapter 3'});
  await expect(third.getByRole('heading')).toHaveText('Advanced JavaScript');
});

test('a chapter with no blueprint entry shows no marks chip', async ({page}) => {
  test.slow();
  // A missing number is shown as nothing, not as a zero: "0 marks" would
  // read as "this chapter is not examined", which is a different claim.
  const commerce = await db().stream.findUniqueOrThrow({where: {code: 'COM'}});
  const subject = await db().subject.findFirstOrThrow({where: {courseId: commerce.id}});
  const saved = await db().blueprint.findFirst({where: {subjectId: subject.id}});

  await signIn(page, DEMO.commerce.loginId, DEMO.commerce.password);
  await page.goto('/s/roadmap');

  // Commerce has no roadmaps, but every chapter is still listed (UI review,
  // D-145) as a plain card to its chapter page — and none claims "0 marks".
  await expect(page.getByRole('heading', {name: 'Digital Marketing'}).first()).toBeVisible();
  await expect(page.getByText(/\b0 marks\b/)).toHaveCount(0);
  expect(saved, 'Commerce does have a blueprint, so this is about roadmaps').not.toBeNull();
});
