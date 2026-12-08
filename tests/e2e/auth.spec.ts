import {type Page, expect, test} from '@playwright/test';
import {DEMO, LOCKABLE, signIn, signOut, submit, unlock} from './helpers/auth';

/**
 * M2 — sign-in, sessions, role boundaries (spec §6, §12.1, §16).
 *
 * Everything here asserts on the URL or on a message inside the card, so it
 * holds on a phone as well as a lab PC. Anything that needs the desktop
 * sidebar lives in auth.desktop.spec.ts.
 *
 * The specs that change account state put the account back to a known state
 * first, rather than hoping the previous run left it clean.
 */

test.describe('signing in', () => {
  test.beforeEach(async ({page}) => {
    await unlock(DEMO.science.loginId);
    await unlock(DEMO.faculty.loginId);
    await signOut(page);
  });

  test('a student lands on the student home', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await expect(page).toHaveURL(/\/s$/);
  });

  test('a faculty member lands on the faculty dashboard', async ({page}) => {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await expect(page).toHaveURL(/\/f$/);
  });

  test('a wrong password says so without saying which part was wrong', async ({page}) => {
    await signIn(page, DEMO.science.loginId, 'definitely-not-it');
    await expect(page.getByText('That did not work')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test('an unknown login id gets the same answer as a wrong password', async ({page}) => {
    await signIn(page, '2026SUJC09999', 'definitely-not-it');
    await expect(page.getByText('That did not work')).toBeVisible();
  });

  test('the super admin cannot sign in on the shared page', async ({page}) => {
    const email = process.env.SUPER_ADMIN_EMAIL ?? 'it.admin@sandipuniversity.edu.in';
    const password = process.env.SUPER_ADMIN_INITIAL_PASSWORD ?? 'SuperAdmin@123';
    await unlock(email);

    await signIn(page, email, password);
    await expect(page.getByText('That did not work')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test('a signed-in student is sent home from the sign-in page', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await expect(page).toHaveURL(/\/s$/);

    await page.goto('/login');
    await expect(page).toHaveURL(/\/s$/);
  });

  test('a deep link survives the detour through sign-in', async ({page}) => {
    // An exam link, which is the one a student is most likely to open cold.
    await page.goto('/s/exam/demo-attempt');
    await expect(page).toHaveURL(/\/login\?next=%2Fs%2Fexam%2Fdemo-attempt$/);

    await page.getByRole('textbox', {name: /PRN or faculty ID/}).fill(DEMO.science.loginId);
    await page.getByRole('textbox', {name: /^Password/}).fill(DEMO.science.password);
    await submit(page, page.getByRole('button', {name: 'Sign in', exact: true}));

    await expect(page).toHaveURL(/\/s\/exam\/demo-attempt$/);
  });
});

test.describe('role boundaries', () => {
  test.beforeEach(async ({page}) => {
    await unlock(DEMO.science.loginId);
    await unlock(DEMO.faculty.loginId);
    await signOut(page);
  });

  test('a student is refused the faculty area', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/f');

    await expect(page.getByText('You are not allowed to open this page')).toBeVisible();
    // The URL is left alone on purpose, so the refusal is about this page.
    await expect(page).toHaveURL(/\/f$/);
  });

  test('a student is refused the super-admin area', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/sa');

    await expect(page.getByText('You are not allowed to open this page')).toBeVisible();
    await expect(page).toHaveURL(/\/sa$/);
  });

  test('a faculty member is refused the super-admin area', async ({page}) => {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto('/sa');

    await expect(page.getByText('You are not allowed to open this page')).toBeVisible();
    await expect(page).toHaveURL(/\/sa$/);
  });

  test('a signed-out visitor is sent to sign in, not refused', async ({page}) => {
    await page.goto('/sa');
    await expect(page).toHaveURL(/\/login\?next=/);
  });
});

test.describe('lockout', () => {
  test('five wrong passwords lock the account', async ({page}, testInfo) => {
    // One burnable account per project, so the desktop and phone runs cannot
    // lock each other out halfway through an assertion.
    const account = LOCKABLE[testInfo.project.name] ?? LOCKABLE['desktop-chromium']!;
    await unlock(account.loginId);
    await signOut(page);

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await signIn(page, account.loginId, `wrong-${attempt}`);
      await expect(page.getByText('That did not work')).toBeVisible();
    }

    await signIn(page, account.loginId, 'wrong-5');
    await expect(page.getByText('Account locked for now')).toBeVisible();

    // The right password is refused too while the lock holds.
    await signIn(page, account.loginId, account.password);
    await expect(page.getByText('Account locked for now')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    // And it works again the moment the lock is lifted.
    await unlock(account.loginId);
    await signIn(page, account.loginId, account.password);
    await expect(page).toHaveURL(/\/s$/);
  });
});

/**
 * Control heights (spec §5.4 on a phone, §5.2 on a lab PC).
 *
 * One rule in app/globals.css floors every interactive control at 44px below
 * 768px and leaves the desktop on Astryx's 36px. Measuring it here is what
 * stops a later screen quietly dropping below either figure, and what catches
 * the rule leaking out of its media query onto a desktop form.
 */
test.describe('control heights', () => {
  const EVERY_CONTROL =
    '.astryx-button, .astryx-text-input, .astryx-selector, .astryx-segmented-control-item';
  const FORM_CONTROLS = '.astryx-button, .astryx-text-input, .astryx-selector';

  const measure = (page: Page, selector: string) =>
    page.locator(selector).evaluateAll((nodes) =>
      nodes.map((node) => ({
        label: node.textContent?.trim().slice(0, 20) || '(icon)',
        height: Math.round(node.getBoundingClientRect().height),
      })),
    );

  for (const path of ['/login', '/sa/login']) {
    test(`controls on ${path} suit the viewport`, async ({page}) => {
      await page.goto(path);

      const width = page.viewportSize()?.width ?? 0;
      expect(width).toBeGreaterThan(0);

      if (width < 768) {
        // A thumb needs 44px, and that includes the language switch.
        const controls = await measure(page, EVERY_CONTROL);
        expect(controls.length).toBeGreaterThan(0);
        for (const control of controls) {
          expect(control.height, `${control.label} on ${path}`).toBeGreaterThanOrEqual(44);
        }
      } else {
        // A mouse does not, and a 44px form on a lab PC would mean the rule
        // had escaped its media query. 36px is Astryx's `size="lg"`.
        const controls = await measure(page, FORM_CONTROLS);
        expect(controls.length).toBeGreaterThan(0);
        for (const control of controls) {
          expect(control.height, `${control.label} on ${path}`).toBe(36);
        }
      }
    });
  }
});
