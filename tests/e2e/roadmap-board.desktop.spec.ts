import {readFile} from 'node:fs/promises';
import {expect, test} from '@playwright/test';
import {DEMO, db, signIn, signOut} from './helpers/auth';
import {acceptRoadmapUpload} from '../../lib/roadmaps/service';
import {processRoadmapIngest} from '../../worker/processors/roadmap-ingest';

/**
 * Putting roadmaps up, and seeding a syllabus from one (M10A §7, §7A).
 *
 * The board is a slot per chapter rather than a list of uploads, because the
 * question a teacher has is "which chapters still have none" — so the test
 * checks the empty rows as carefully as the full ones.
 *
 * The seeding half is where the care is. A chapter carries a question bank
 * and a year of student answers, so the diff is shown before anything is
 * written and **nothing is ever deleted**: what a new poster no longer
 * mentions is reported, not removed.
 */

test.describe.configure({mode: 'serial'});

test('the board shows a slot for every chapter, filled or not', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/roadmaps');

  await expect(page.getByRole('heading', {name: 'Roadmaps', level: 1})).toBeVisible();

  // It opens on a course that has roadmaps, not on the first one in the
  // alphabet: Std 11 sorts first and is not live until its NEP syllabus
  // lands, so "the first course" is an empty board for a class nobody teaches.
  const where = page.getByRole('navigation', {name: 'Where you are'});
  await expect(where).toContainText('Science');
  await expect(where).toContainText('Information Technology');

  // The complete map and six chapters, each with its own row.
  const rows = page.getByRole('listitem');
  await expect(rows).toHaveCount(7);
  await expect(rows.first()).toContainText('Complete syllabus');
  await expect(rows.nth(1)).toContainText('Chapter 1');
  await expect(rows.nth(6)).toContainText('Chapter 6');

  // Every slot has a readable roadmap, and says what it holds. Asserted as
  // "none is empty" rather than "seven say Live": a row whose last upload
  // failed still shows Live, because students still read it, and pinning the
  // badge count would make this depend on what another spec left behind.
  await expect(page.getByText('None yet')).toHaveCount(0);
  await expect(page.getByText('Live', {exact: true})).toHaveCount(7);
  await expect(rows.nth(1)).toContainText('142 concepts');
});

test('a chapter with no roadmap offers Upload, not Replace', async ({page}) => {
  test.slow();
  // Commerce starts with nothing, which is the state every subject begins in
  // and the one the board exists to make visible. Cleared first, because a
  // run stopped half way is not a reason for the next one to fail.
  const commerce = await db().stream.findUniqueOrThrow({where: {code: 'COM'}});
  const subject = await db().subject.findFirstOrThrow({where: {courseId: commerce.id}});
  await db().roadmapAsset.deleteMany({where: {subjectId: subject.id}});

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto(`/f/roadmaps?course=${commerce.id}`);

  await expect(page.getByRole('navigation', {name: 'Where you are'})).toContainText('Commerce');
  await expect(page.getByText('None yet').first()).toBeVisible();
  await expect(page.getByRole('button', {name: 'Upload', exact: true}).first()).toBeVisible();
  await expect(page.getByRole('button', {name: 'Replace', exact: true})).toHaveCount(0);
  // Nothing to preview or seed from.
  await expect(page.getByRole('link', {name: 'Preview'})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Seed syllabus'})).toHaveCount(0);
});

test('uploading a poster puts it on the board and in front of students', async ({page}) => {
  test.slow();
  const commerce = await db().stream.findUniqueOrThrow({where: {code: 'COM'}});
  const subject = await db().subject.findFirstOrThrow({where: {courseId: commerce.id}});

  // Start clean, so a re-run tests the same thing.
  await db().roadmapAsset.deleteMany({where: {subjectId: subject.id}});

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto(`/f/roadmaps?course=${commerce.id}`);

  const row = page.getByRole('listitem').filter({hasText: 'Chapter 1'});
  await row.getByRole('button', {name: 'Upload', exact: true}).click();
  await page
    .locator('input[type=file]')
    .nth(1)
    .setInputFiles('fixtures/roadmaps/html/XII-Sci-Ch1.html');

  // The upload is accepted in the request; the render happens in the worker,
  // so the row says so rather than pretending to be done.
  await expect(page.getByTestId('roadmap-outcome')).toContainText('rendering', {timeout: 30_000});

  await db().roadmapAsset.deleteMany({where: {subjectId: subject.id}});
});

test('seeding a syllabus shows the diff first and deletes nothing', async ({page}) => {
  test.slow();

  // Set up on **Commerce**, which nothing else uses, and clean up after.
  //
  // Seeding is by nature a one-way change: run it on a shared chapter and
  // the second run has nothing to add, so the test passes once and then
  // fails for ever on a button it cannot click. A chapter this test owns
  // outright is the only way to assert the whole path every time.
  const commerce = await db().stream.findUniqueOrThrow({where: {code: 'COM'}});
  const subject = await db().subject.findFirstOrThrow({where: {courseId: commerce.id}});
  const chapter = await db().chapter.findFirstOrThrow({
    where: {subjectId: subject.id, number: 1},
    select: {id: true},
  });

  await db().roadmapAsset.deleteMany({where: {subjectId: subject.id}});
  const topicsBefore = await db().topic.findMany({
    where: {chapterId: chapter.id},
    select: {id: true},
  });
  const conceptNamesBefore = (
    await db().concept.findMany({
      where: {topic: {chapterId: chapter.id}},
      select: {name: true},
    })
  ).map((row) => row.name);

  const faculty = await db().user.findFirstOrThrow({where: {role: 'FACULTY'}});
  const accepted = await acceptRoadmapUpload(faculty.id, {
    subjectId: subject.id,
    chapterId: chapter.id,
    fileName: 'XII-Sci-Ch1.html',
    bytes: new Uint8Array(await readFile('fixtures/roadmaps/html/XII-Sci-Ch1.html')),
  });
  await processRoadmapIngest({
    data: {assetId: accepted.assetId, revision: accepted.revision},
    attemptsMade: 1,
    opts: {attempts: 2},
  } as never);

  try {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(`/f/roadmaps?course=${commerce.id}`);

    const row = page.getByRole('listitem').filter({hasText: 'Chapter 1'});
    await row.getByRole('button', {name: 'Seed syllabus'}).click();

    // What it would do, before it does it.
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('New topics');
    await expect(dialog).toContainText('In the syllabus, not on this roadmap');
    await expect(dialog).toContainText('removing them is your decision');

    await dialog.getByRole('button', {name: 'Add these to the syllabus'}).click();
    await expect(page.getByTestId('roadmap-outcome')).toContainText('Added', {timeout: 30_000});

    // Added to, never cut down: every concept that was there is still there
    // by name, with whatever questions and answers hang off it.
    const after = (
      await db().concept.findMany({
        where: {topic: {chapterId: chapter.id}},
        select: {name: true},
      })
    ).map((entry) => entry.name);
    expect(after.length).toBeGreaterThan(conceptNamesBefore.length);
    for (const name of conceptNamesBefore) expect(after, `${name} survived`).toContain(name);

    // And running it again proposes nothing. A diff that keeps offering the
    // same rows is one whose writes are silently failing — which happened:
    // new concepts were numbered from 1, collided with the existing codes,
    // and were skipped for ever.
    await page.reload();
    await page
      .getByRole('listitem')
      .filter({hasText: 'Chapter 1'})
      .getByRole('button', {name: 'Seed syllabus'})
      .click();
    await expect(page.getByRole('dialog')).toContainText('already matches');
  } finally {
    // Only what this test made: the chapter's own seeded rows stay.
    const keep = new Set(topicsBefore.map((topic) => topic.id));
    const mine = (await db().topic.findMany({where: {chapterId: chapter.id}, select: {id: true}}))
      .filter((topic) => !keep.has(topic.id))
      .map((topic) => topic.id);

    await db().concept.deleteMany({where: {topicId: {in: mine}}});
    await db().topic.deleteMany({where: {id: {in: mine}}});
    await db().roadmapAsset.deleteMany({where: {subjectId: subject.id}});
  }
});

test('a student searching from Home lands on the roadmap', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);

  // The posters hold far more of what a chapter covers than the seeded
  // syllabus does, so search has to reach them or it answers "nothing" for
  // most of what a student types.
  await page.goto('/s/search?q=datetime-local');
  await expect(page.getByText('On the roadmaps')).toBeVisible();

  await page.getByRole('link', {name: 'Show me on the map'}).first().click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+\?x=\d+/);

  // It opens looking at the thing, not at the top of the poster.
  const stage = page.getByTestId('roadmap-stage');
  await expect(stage).toBeVisible();
  await expect.poll(async () => Number(await stage.getAttribute('data-zoom'))).toBeGreaterThan(50);
});

test('the old syllabus index redirects, and the chapter pages do not', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);

  // The roadmap index replaced the chapter list.
  await page.goto('/s/syllabus');
  await page.waitForURL(/\/s\/roadmap$/);

  // The chapter page stays: it is where a concept's quick test lives, and
  // the simplified M10A gives the roadmap no practise button of its own.
  // Sending a student from a working quick test to a page without one would
  // be a regression dressed up as progress (D-85).
  const chapter = await db().chapter.findFirstOrThrow({
    where: {stream: {code: 'SCI'}, number: 1},
    select: {code: true},
  });
  const response = await page.goto(`/s/syllabus/${chapter.code}`);
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(new RegExp(`/s/syllabus/${chapter.code}$`));
});

test('a roadmap offers the chapter’s practice, and the preview is the student’s view', async ({
  page,
}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/roadmap');
  await page.getByRole('heading', {name: 'Chapter 1 · Advanced Web Designing'}).click();
  await page.waitForURL(/\/s\/roadmap\/[a-z0-9]+$/);

  // Neither is a dead end: reading here, practising there.
  await expect(page.getByRole('link', {name: 'Practise this chapter'})).toBeVisible();

  const assetId = page.url().split('/').pop()!.split('?')[0]!;

  // A signed-in user is sent home from /login, so the student leaves first.
  await signOut(page);
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);

  await page.goto(`/f/roadmaps/${assetId}`);
  await expect(page.getByText('Teacher preview')).toBeVisible();
  // The same viewer, deliberately — a preview that shows something else is
  // not a preview.
  await expect(page.getByTestId('roadmap-stage')).toBeVisible();
  await expect(page.getByRole('radio', {name: 'List'})).toBeVisible();
});

test('a roadmap file is fixture HTML, not something else', async () => {
  // A guard on the fixture rather than the app: these tests upload a real
  // poster, and one truncated by a bad merge would make several of them fail
  // in ways that look like product bugs.
  const html = await readFile('fixtures/roadmaps/html/XII-Sci-Ch1.html', 'utf8');
  expect(html.length).toBeGreaterThan(100_000);
  expect(html).toContain('Advanced Web Designing');
});
