import {type APIRequestContext, expect, test} from '@playwright/test';
import {db, signInSuperAdmin} from './helpers/auth';

/**
 * Backup monitoring (Phase 2 §G3.4). The backup container records each run
 * in Setting; these tests write those rows directly — there is no backup
 * service in development — and check what the super admin and an uptime
 * monitor are told.
 */

test.describe.configure({mode: 'serial'});

const KEYS = ['backup.lastAt', 'backup.lastRun', 'backup.snapshots', 'backup.lastVerify'];
let saved: {key: string; value: unknown}[] = [];

async function put(key: string, value: unknown) {
  await db().setting.upsert({
    where: {key},
    create: {key, value: value as never},
    update: {value: value as never},
  });
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

async function monitor(request: APIRequestContext) {
  const response = await request.get('/api/health/backup');
  return {status: response.status(), body: (await response.json()) as {state: string}};
}

test.beforeAll(async () => {
  saved = await db().setting.findMany({where: {key: {in: KEYS}}});
});

test.afterAll(async () => {
  await db().setting.deleteMany({where: {key: {in: KEYS}}});
  for (const row of saved) await put(row.key, row.value);
});

test('a good backup: no banner, snapshots and the restore check listed, monitor 200', async ({
  page,
  request,
}) => {
  await put('backup.lastAt', hoursAgo(3));
  await put('backup.lastRun', {
    at: hoursAgo(3),
    ok: true,
    tag: 'nightly',
    snapshot: 'a1b2c3d4',
    durationS: 41,
    dbBytes: 5_000_000,
    addedBytes: 900_000,
    totalBytes: 360_000_000,
    offsite: 'ok',
    error: '',
  });
  await put('backup.snapshots', [
    {id: 'a1b2c3d4', time: hoursAgo(3), tags: ['nightly'], files: 10790, bytes: 360_000_000},
    {id: 'e5f6a7b8', time: hoursAgo(27), tags: ['nightly'], files: 10700, bytes: 355_000_000},
  ]);
  await put('backup.lastVerify', {
    at: hoursAgo(2),
    ok: true,
    snapshot: 'a1b2c3d4',
    from: 'local',
    durationS: 8,
    checks: [{name: 'migrations', ok: true, detail: '17 applied'}],
  });

  expect(await monitor(request)).toMatchObject({status: 200, body: {state: 'ok'}});

  await signInSuperAdmin(page);
  await page.goto('/sa');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  await expect(page.getByText('The last backup failed')).toHaveCount(0);

  await page.goto('/sa/backups');
  await expect(page.getByRole('cell', {name: 'a1b2c3d4'})).toBeVisible();
  await expect(page.getByRole('cell', {name: 'e5f6a7b8'})).toBeVisible();
  await expect(page.getByText('Copied')).toBeVisible();
  await expect(
    page.getByRole('heading', {name: 'Restore check of snapshot a1b2c3d4'}),
  ).toBeVisible();
});

test('a failed backup: red banner on the dashboard with the reason, monitor 503', async ({
  page,
  request,
}) => {
  await put('backup.lastAt', hoursAgo(20));
  await put('backup.lastRun', {
    at: hoursAgo(1),
    ok: false,
    tag: 'nightly',
    snapshot: '',
    durationS: 3,
    dbBytes: 0,
    addedBytes: 0,
    totalBytes: 0,
    offsite: 'skipped',
    error: 'pg_dump failed',
  });

  expect(await monitor(request)).toMatchObject({status: 503, body: {state: 'failed'}});

  await signInSuperAdmin(page);
  await page.goto('/sa');
  await expect(page.getByText('The last backup failed')).toBeVisible();
  await expect(page.getByText(/pg_dump failed/)).toBeVisible();
  await page.getByRole('link', {name: 'Open backups'}).click();
  await expect(page).toHaveURL(/\/sa\/backups$/);
  await expect(page.getByText('The last backup failed')).toBeVisible();
});

test('a backup older than 26 hours is stale', async ({request}) => {
  await put('backup.lastAt', hoursAgo(30));
  await put('backup.lastRun', {
    at: hoursAgo(30),
    ok: true,
    tag: 'nightly',
    snapshot: 'a1b2c3d4',
    durationS: 41,
    dbBytes: 0,
    addedBytes: 0,
    totalBytes: 0,
    offsite: 'ok',
    error: '',
  });
  expect(await monitor(request)).toMatchObject({status: 503, body: {state: 'stale'}});
});
