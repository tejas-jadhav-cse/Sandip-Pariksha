import {expect, test} from '@playwright/test';

test.describe('M0 scaffold', () => {
  test('health route reports the web process is up', async ({request}) => {
    const response = await request.get('/api/health');
    expect(response.ok()).toBe(true);

    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.service).toBe('web');
  });

  test('the root redirects to the sign-in page', async ({page}) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('the sign-in page renders the hero and the form', async ({page}) => {
    await page.goto('/login');

    await expect(
      page.getByRole('heading', {name: 'Practise IT the way the board tests it.'}),
    ).toBeVisible();
    // Astryx appends the "Required" marker to the accessible name.
    await expect(page.getByRole('textbox', {name: /PRN or faculty ID/})).toBeVisible();
    await expect(page.getByRole('textbox', {name: /^Password/})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Sign in'})).toBeVisible();
  });

  test('the language switch turns the interface Marathi', async ({page}) => {
    await page.goto('/login');

    // Selecting re-renders the server components, so the radio's own state
    // only settles after the refresh — assert on the result, not the click.
    await page.getByRole('radio', {name: 'मराठी'}).click();

    await expect(page.locator('html')).toHaveAttribute('lang', 'mr');
    await expect(page.getByText('तुमच्या आयटी शिक्षकांना', {exact: false})).toBeVisible();
  });

  test('the super-admin sign-in page is reachable only by its own URL', async ({page}) => {
    await page.goto('/login');
    await expect(page.locator('a[href="/sa/login"]')).toHaveCount(0);

    await page.goto('/sa/login');
    await expect(page.getByRole('textbox', {name: /Authenticator code/})).toBeVisible();
  });
});
