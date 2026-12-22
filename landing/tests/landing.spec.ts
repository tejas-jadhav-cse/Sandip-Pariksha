import AxeBuilder from '@axe-core/playwright';
import {type Page, expect, test} from '@playwright/test';
import {FAKE_LMS} from '../playwright.config';

/** The public landing page (D-167). See landing/playwright.config.ts. */

const HEADLINE_EN = 'Practise smarter. Walk into your HSC IT exam ready.';
const HEADLINE_MR = 'हुशारीने सराव करा. HSC IT परीक्षेला पूर्ण तयारीने जा.';

/** Waits until React owns the page, so typing and clicking are not lost. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const box = document.querySelector('.lp-join input');
    return box !== null && Object.keys(box).some((key) => key.startsWith('__reactProps'));
  });
}

test.describe('routing', () => {
  test('a signed-out visitor sees the landing page at /', async ({page}) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', {level: 1})).toHaveText(HEADLINE_EN);
    await expect(page).toHaveTitle(/HSC IT practice, roadmaps and live exams/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    // One h1, and the landmarks.
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('header')).toHaveCount(1);
    await expect(page.locator('main')).toHaveCount(1);
    await expect(page.locator('footer')).toHaveCount(1);
  });

  test('a signed-in visitor is sent on to the LMS before the page renders', async ({request}) => {
    const response = await request.get('/', {
      headers: {cookie: 'sujc_session=any-session'},
      maxRedirects: 0,
    });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe(`${FAKE_LMS}/`);
    expect(await response.text()).not.toContain(HEADLINE_EN);
  });

  test('/en and /mr are not public addresses of their own', async ({request}) => {
    const en = await request.get('/en', {maxRedirects: 0});
    expect(en.status()).toBe(308);
    expect(new URL(en.headers().location!, 'http://x').pathname).toBe('/');
    const mr = await request.get('/mr', {maxRedirects: 0});
    expect(mr.headers().location).toMatch(/\/\?lang=mr$/);
  });

  test('robots, sitemap and share image', async ({request}) => {
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Allow: /$');
    for (const path of ['/s/', '/f/', '/sa/', '/api/'])
      expect(robots).toContain(`Disallow: ${path}`);
    expect(robots).not.toMatch(/Disallow: \/s\n/);
    const sitemap = await (await request.get('/sitemap.xml')).text();
    expect(sitemap).toContain('hreflang="mr"');
    const og = await request.get('/lp/og');
    expect(og.headers()['content-type']).toBe('image/png');
  });
});

test.describe('head', () => {
  test('canonical, hreflang, Open Graph and structured data', async ({page}) => {
    await page.goto('/');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      /^http:\/\/127\.0\.0\.1:\d+\/?$/,
    );
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute(
      'href',
      /:\d+\/?$/,
    );
    await expect(page.locator('link[rel="alternate"][hreflang="mr"]')).toHaveAttribute(
      'href',
      /\/\?lang=mr$/,
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/lp\/og$/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    );
    const types = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((nodes) => nodes.map((node) => JSON.parse(node.textContent ?? '{}')['@type']));
    expect(types).toEqual(['EducationalOrganization', 'FAQPage']);
  });

  test('the Marathi page names itself canonical', async ({page}) => {
    await page.goto('/?lang=mr');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/\?lang=mr$/);
  });
});

test.describe('actions', () => {
  test('Sign in and Join exam go to the LMS', async ({page}) => {
    await page.goto('/');
    const header = page.locator('header');
    await expect(header.getByRole('link', {name: 'Sign in'})).toHaveAttribute(
      'href',
      `${FAKE_LMS}/login`,
    );
    await expect(header.getByRole('link', {name: 'Join exam'})).toHaveAttribute(
      'href',
      `${FAKE_LMS}/join`,
    );
  });

  test('the code box goes to /join/<code>, normalised', async ({page}) => {
    await page.route(`${FAKE_LMS}/**`, (route) => route.fulfill({status: 200, body: 'LMS'}));
    await page.goto('/');
    await hydrated(page);
    const join = page.getByRole('button', {name: 'Join', exact: true});
    await expect(join).toBeDisabled();
    await page.getByRole('textbox', {name: /Have a test code/}).fill('ABC DEFG HJK');
    await expect(join).toBeEnabled();
    await join.click();
    await expect(page).toHaveURL(`${FAKE_LMS}/join/abc-defg-hjk`);
  });

  test('the section links scroll to their section and mark it', async ({page}) => {
    await page.goto('/');
    await hydrated(page);
    const nav = page.getByRole('navigation', {name: 'Page sections'});
    for (const [name, id] of [
      ['Features', 'features'],
      ['How it works', 'how-it-works'],
      ['For faculty', 'for-faculty'],
      ['FAQ', 'faq'],
    ] as const) {
      await nav.getByRole('link', {name}).click();
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
      await expect(page.locator(`#${id}`)).toBeInViewport();
      await expect(nav.getByRole('link', {name})).toHaveAttribute('aria-current', 'true');
    }
  });

  test('the FAQ opens one answer at a time', async ({page}) => {
    await page.goto('/#faq');
    await hydrated(page);
    await page.getByRole('button', {name: 'Who can sign in?'}).click();
    await expect(page.getByText(/there is no public sign-up/)).toBeVisible();
    await page.getByRole('button', {name: 'Is my data safe?'}).click();
    await expect(page.getByRole('link', {name: 'Read the privacy notice'})).toHaveAttribute(
      'href',
      `${FAKE_LMS}/privacy`,
    );
    await expect(page.getByText(/there is no public sign-up/)).toBeHidden();
  });
});

test.describe('language', () => {
  test('the switch changes the page in place, its lang and the address', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    await hydrated(page);
    await page.locator('header').getByRole('radio', {name: 'मराठी'}).click();
    await expect(page.getByRole('heading', {level: 1})).toHaveText(HEADLINE_MR);
    await expect(page.locator('html')).toHaveAttribute('lang', 'mr');
    await expect(page).toHaveURL(/\/\?lang=mr$/);
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === 'NEXT_LOCALE')?.value).toBe('mr');

    // Remembered: a fresh visit to / is in Marathi.
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'mr');

    await hydrated(page);
    await page.locator('header').getByRole('radio', {name: 'EN'}).click();
    await expect(page.getByRole('heading', {level: 1})).toHaveText(HEADLINE_EN);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('?lang=mr wins over the cookie', async ({page, context, baseURL}) => {
    await context.addCookies([{name: 'NEXT_LOCALE', value: 'en', url: baseURL!}]);
    await page.goto('/?lang=mr');
    await expect(page.getByRole('heading', {level: 1})).toHaveText(HEADLINE_MR);
  });
});

test.describe('phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

  test('the sticky bar appears after the hero and hides near the final call to action', async ({
    page,
  }) => {
    await page.goto('/');
    await hydrated(page);
    const bar = page.getByTestId('sticky-bar');
    await expect(bar).toBeHidden();
    await page.locator('#features').scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 400);
    await expect(bar).toBeVisible();
    await expect(bar.getByRole('link', {name: 'Sign in'})).toBeVisible();
    await page.locator('#get-started').scrollIntoViewIfNeeded();
    await expect(bar).toBeHidden();
  });

  test('the menu opens with the links and both actions, and closes with Escape', async ({page}) => {
    await page.goto('/');
    await hydrated(page);
    await page.getByRole('button', {name: 'Open menu'}).click();
    const drawer = page.getByRole('dialog', {name: 'Menu'});
    await expect(drawer.getByRole('link', {name: 'FAQ'})).toBeVisible();
    await expect(drawer.getByRole('link', {name: 'Sign in'})).toBeVisible();
    await expect(drawer.getByRole('link', {name: 'Join exam'})).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  });

  test('touch targets for the main actions are at least 44 px', async ({page}) => {
    await page.goto('/');
    const targets = [
      page.locator('main').getByRole('link', {name: 'Sign in'}).first(),
      page.getByRole('textbox', {name: /Have a test code/}),
      page.getByRole('button', {name: 'Join', exact: true}),
      page.getByRole('button', {name: 'Open menu'}),
    ];
    for (const target of targets) {
      const box = await target.boundingBox();
      expect(
        box!.height,
        await target.evaluate((el) => el.outerHTML.slice(0, 60)),
      ).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('no horizontal scroll', () => {
  for (const width of [360, 390, 768, 1024, 1440]) {
    test(`at ${width} px`, async ({page}) => {
      await page.setViewportSize({width, height: 900});
      for (const path of ['/', '/?lang=mr']) {
        await page.goto(path);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, path).toBeLessThanOrEqual(0);
      }
    });
  }
});

test.describe('accessibility (axe)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    for (const path of ['/', '/?lang=mr']) {
      test(`${scheme} ${path}`, async ({page}) => {
        await page.emulateMedia({colorScheme: scheme, reducedMotion: 'reduce'});
        await page.goto(path);
        await hydrated(page);
        const results = await new AxeBuilder({page})
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze();
        const serious = results.violations.filter(
          (v) => v.impact === 'serious' || v.impact === 'critical',
        );
        expect(
          serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
        ).toEqual([]);
      });
    }
  }
});
