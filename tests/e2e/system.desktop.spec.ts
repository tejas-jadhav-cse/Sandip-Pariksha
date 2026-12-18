import {expect, test} from '@playwright/test';
import {DEMO, db, signIn, signInSuperAdmin} from './helpers/auth';

/**
 * The System page and the health endpoints (Phase 2 §G4).
 *
 * The resource watch runs in the worker and the errors come from anywhere,
 * so these tests write the rows directly — the same rows the worker and
 * `recordServerError` write — and check what the super admin is shown.
 */

test.describe.configure({mode: 'serial'});

const RESOURCES = 'system.resources';
const REQUEST_ID = 'e2e00000-4c0d-4e5f-8a9b-0c1d2e3f4a5b';
let savedResources: unknown = null;

test.beforeAll(async () => {
  const row = await db().setting.findUnique({where: {key: RESOURCES}});
  savedResources = row?.value ?? null;
  await db().serverError.deleteMany({where: {route: {startsWith: 'e2e:'}}});
});

test.afterAll(async () => {
  await db().serverError.deleteMany({where: {route: {startsWith: 'e2e:'}}});
  if (savedResources === null) await db().setting.deleteMany({where: {key: RESOURCES}});
  else
    await db().setting.update({where: {key: RESOURCES}, data: {value: savedResources as never}});
});

test('health answers with a status and a check per dependency', async ({request}) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject({ok: true, service: 'web'});
  expect(['ok', 'warn', 'down']).toContain(body.status);
  for (const key of ['database', 'redis', 'storage', 'worker', 'backup', 'disk']) {
    expect(body.checks[key]).toHaveProperty('ok');
  }
  expect(body.checks.database.ok).toBe(true);
  expect(typeof body.version).toBe('string');

  // A strict caller gets 200 too while nothing critical is down.
  expect((await request.get('/api/health?strict=1')).status()).toBe(200);
});

test('the System page shows services, resources, and the recorded errors', async ({page}) => {
  await db().setting.upsert({
    where: {key: RESOURCES},
    create: {key: RESOURCES, value: snapshot(81.5) as never},
    update: {value: snapshot(81.5) as never},
  });
  await db().serverError.create({
    data: {
      service: 'web',
      route: 'e2e:render:/s/practice',
      method: 'GET',
      requestId: REQUEST_ID,
      digest: '1234567890',
      message: 'e2e: the database went away',
    },
  });

  await signInSuperAdmin(page);
  await page.goto('/sa/system');

  await expect(page.getByRole('heading', {name: 'System health', level: 1})).toBeVisible();
  await expect(page.getByText('Active users now')).toBeVisible();
  await expect(page.getByText('Live exams in progress')).toBeVisible();
  await expect(page.getByText('App version')).toBeVisible();

  await expect(page.getByRole('heading', {name: 'Services'})).toBeVisible();
  for (const name of ['Web app', 'Live exam server', 'Roadmap server', 'Background worker']) {
    await expect(page.getByText(name, {exact: true})).toBeVisible();
  }

  await expect(page.getByRole('heading', {name: 'Server resources'})).toBeVisible();
  await expect(page.getByText('Memory used')).toBeVisible();
  await expect(page.getByText('81.5%')).toBeVisible();
  await expect(page.getByText(/Measured by the worker every 15 minutes/)).toBeVisible();

  await expect(page.getByRole('heading', {name: 'Server errors'})).toBeVisible();
  await expect(page.getByRole('cell', {name: /e2e:render:\/s\/practice/})).toBeVisible();
  await expect(page.getByRole('cell', {name: new RegExp(REQUEST_ID)})).toBeVisible();
  await expect(page.getByText('Digest 1234567890')).toBeVisible();
});

test('a watch that has stopped says so', async ({page}) => {
  const old = {...snapshot(40), at: new Date(Date.now() - 2 * 3_600_000).toISOString()};
  await db().setting.update({where: {key: RESOURCES}, data: {value: old as never}});

  await signInSuperAdmin(page);
  await page.goto('/sa/system');
  await expect(page.getByText(/The worker's resource watch has stopped/)).toBeVisible();
});

test('the overview links to it, and only the super admin may open it', async ({page}) => {
  await signInSuperAdmin(page);
  await page.goto('/sa');
  await page.getByRole('link', {name: 'System health and errors'}).click();
  await expect(page).toHaveURL(/\/sa\/system$/);

  await page.context().clearCookies();
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/sa/system');
  await expect(
    page.getByRole('heading', {name: 'You are not allowed to open this page'}),
  ).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Server errors'})).toHaveCount(0);
});

function snapshot(memoryPercent: number) {
  return {
    at: new Date().toISOString(),
    level: memoryPercent >= 85 ? 'warn' : 'ok',
    disk: {
      path: '/',
      totalBytes: 200 * 1024 ** 3,
      freeBytes: 120 * 1024 ** 3,
      usedPercent: 40,
      level: 'ok',
    },
    memory: {
      totalBytes: 12 * 1024 ** 3,
      availableBytes: Math.round(12 * 1024 ** 3 * (1 - memoryPercent / 100)),
      usedPercent: memoryPercent,
      level: memoryPercent >= 85 ? 'warn' : 'ok',
    },
    databaseBytes: 250 * 1024 ** 2,
    storageBytes: 3 * 1024 ** 3,
    durationMs: 900,
  };
}
