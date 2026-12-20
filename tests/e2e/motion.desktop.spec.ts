import {type Page, expect, test} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';

/**
 * The motion brief's checks (D-153 – D-159): reduced motion really reduces,
 * the exam paper stays calm, a tab switch never shows the old tab again, and
 * a dialog gives focus back to what opened it.
 */

type Running = {name: string; duration: number; iterations: number; moves: boolean};

/** Every animation still running on the page, with whether it moves anything. */
async function running(page: Page): Promise<Running[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === 'running')
      .map((a) => {
        const effect = a.effect as KeyframeEffect | null;
        const timing = effect?.getComputedTiming();
        const frames = effect?.getKeyframes() ?? [];
        return {
          name: (a as CSSAnimation).animationName ?? a.constructor.name,
          duration: Number(timing?.duration ?? 0),
          iterations: Number(timing?.iterations ?? 1),
          moves: frames.some((f) => 'transform' in f || 'translate' in f || 'scale' in f),
        };
      }),
  );
}

/**
 * Closes the demo student's open full mocks (expired, Start closes them), so
 * this spec neither resumes one past its instructions nor leaves one open
 * for the next spec that clicks Start (the exam and a11y specs).
 */
async function expireOpenMocks(): Promise<void> {
  const user = await db().user.findUniqueOrThrow({where: {loginId: DEMO.science.loginId}});
  await db().attempt.updateMany({
    where: {
      userId: user.id,
      status: 'IN_PROGRESS',
      deadlineAt: {not: null},
      paper: {kind: 'FULL_MOCK'},
    },
    data: {deadlineAt: new Date(Date.now() - 120_000)},
  });
}

async function english(): Promise<void> {
  // Other suites can leave the demo student in Marathi.
  await db().user.update({where: {loginId: DEMO.science.loginId}, data: {uiLanguage: 'en'}});
}

// Never leave an open mock behind for the next spec.
test.afterEach(async () => {
  await expireOpenMocks();
});

test.describe('under Reduce motion', () => {
  test.use({reducedMotion: 'reduce'});

  test('student screens run no moving or long animation', async ({page}) => {
    test.slow();
    await english();
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    for (const path of ['/s', '/s/practice', '/s/tests', '/s/progress', '/s/roadmap']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(300);
      const left = (await running(page)).filter(
        (a) => a.moves || a.duration > 150 || !Number.isFinite(a.iterations),
      );
      expect(left, path).toEqual([]);
    }
  });
});

test('the exam paper runs no decorative or looping animation', async ({page}) => {
  test.slow();
  await english();
  await expireOpenMocks();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/tests');
  await page
    .getByRole('button', {name: /^(Start|Resume)$/})
    .first()
    .click();
  await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});
  await page.getByRole('checkbox', {name: 'I have read the instructions'}).click();
  await page.getByRole('button', {name: 'START EXAM'}).click();
  await expect(page.getByRole('heading', {name: /^Question No /})).toBeVisible();
  await page.waitForTimeout(500);

  const left = await running(page);
  expect(left.filter((a) => /^motion-|confetti|breathe|cell-in|today/.test(a.name))).toEqual([]);
  expect(
    left.filter((a) => !Number.isFinite(a.iterations) && !/spin|progress/i.test(a.name)),
  ).toEqual([]);
});

test('a tab switch never draws the old tab again', async ({page}) => {
  await english();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/tests');
  await expect(page.getByRole('heading', {name: /^Mock test · /})).toBeVisible();

  // Until hydration a click does nothing; click until the panel changes,
  // watching every frame from the click on for the mock tab's heading.
  await expect(async () => {
    const sawOld = await page.evaluate(async () => {
      const tab = [...document.querySelectorAll('button')].find((b) =>
        /^(Papers)+$/.test(b.textContent?.trim() ?? ''),
      );
      tab?.click();
      let seen = false;
      let changed = false;
      const t0 = performance.now();
      await new Promise<void>((done) => {
        const frame = () => {
          const mock = !!document
            .querySelector('.motion-fade h3, .motion-fade h2')
            ?.textContent?.startsWith('Mock test ·');
          if (!mock) changed = true;
          else if (changed) seen = true;
          if (performance.now() - t0 < 600) requestAnimationFrame(frame);
          else done();
        };
        requestAnimationFrame(frame);
      });
      return {seen, changed};
    });
    expect(sawOld.changed).toBe(true);
    expect(sawOld.seen).toBe(false);
  }).toPass({timeout: 30_000});
});

test('a dialog gives focus back to the button that opened it', async ({page}) => {
  await english();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  const trigger = page.getByRole('button', {name: 'Sign out'}).first();
  await expect(async () => {
    await trigger.click();
    await expect(page.getByRole('alertdialog')).toBeVisible({timeout: 2_000});
  }).toPass({timeout: 30_000});
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeHidden();
  await expect(trigger).toBeFocused();

  // "?" opens the shortcuts, Escape closes them.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', {name: 'Keyboard shortcuts'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', {name: 'Keyboard shortcuts'})).toBeHidden();
});
