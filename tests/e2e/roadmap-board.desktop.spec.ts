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
 * The seeding half is where the care is. It runs by itself when a chapter's
 * roadmap goes live (D-123), and a chapter carries a question bank and a year
 * of student answers — so it adds and renames, and removes only what the
 * poster no longer lists **and** nothing is tagged to.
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

  // The complete map and six chapters, each with its own row. Scoped to the
  // board: the "where you are" breadcrumbs are a list too (D-137).
  const rows = page.getByTestId('roadmap-slots').getByRole('listitem');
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
  // Nothing to preview.
  await expect(page.getByRole('link', {name: 'Preview'})).toHaveCount(0);
});

test('uploading a poster puts it on the board and in front of students', async ({page}) => {
  test.slow();
  const commerce = await db().stream.findUniqueOrThrow({where: {code: 'COM'}});
  const subject = await db().subject.findFirstOrThrow({where: {courseId: commerce.id}});

  // Start clean, so a re-run tests the same thing.
  await db().roadmapAsset.deleteMany({where: {subjectId: subject.id}});

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto(`/f/roadmaps?course=${commerce.id}`);

  const row = page
    .getByTestId('roadmap-slots')
    .getByRole('listitem')
    .filter({hasText: 'Chapter 1'});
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

test('a chapter roadmap fills in its syllabus by itself, and keeps every concept with questions', async () => {
  test.slow();

  // On **Commerce**, which nothing else uploads roadmaps to, and cleaned up
  // after: the seed is a one-way change, so a test that shares a chapter
  // passes once and then has nothing left to add (D-123).
  const commerce = await db().stream.findUniqueOrThrow({where: {code: 'COM'}});
  const subject = await db().subject.findFirstOrThrow({where: {courseId: commerce.id}});
  const chapter = await db().chapter.findFirstOrThrow({
    where: {subjectId: subject.id, number: 1},
    select: {id: true, versionId: true},
  });

  await db().roadmapAsset.deleteMany({where: {subjectId: subject.id}});
  const before = await db().concept.findMany({
    where: {topic: {chapterId: chapter.id}},
    select: {id: true, name: true, _count: {select: {questions: true}}},
  });
  const topicsBefore = new Set(
    (await db().topic.findMany({where: {chapterId: chapter.id}, select: {id: true}})).map(
      (topic) => topic.id,
    ),
  );

  // A topic the poster does not list, with one concept nobody tagged a
  // question to: the seed may take it away. The tagged ones must stay.
  const probeTopic = await db().topic.create({
    data: {
      versionId: chapter.versionId,
      chapterId: chapter.id,
      number: '1.99',
      name: 'Probe topic',
    },
  });
  await db().concept.create({
    data: {
      versionId: chapter.versionId,
      topicId: probeTopic.id,
      number: '1.99.1',
      code: 'COM-1.99.1',
      name: 'Probe concept nobody uses',
    },
  });

  const faculty = await db().user.findFirstOrThrow({where: {role: 'FACULTY'}});
  const upload = async () => {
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
  };

  try {
    await upload();

    const after = await db().concept.findMany({
      where: {topic: {chapterId: chapter.id}},
      select: {id: true, name: true},
    });
    // Added to: the poster lists far more than the sample syllabus.
    expect(after.length).toBeGreaterThan(before.length);
    // Every concept with a question is still there, by id.
    const ids = new Set(after.map((concept) => concept.id));
    for (const concept of before.filter((entry) => entry._count.questions > 0)) {
      expect(ids.has(concept.id), `${concept.name} survived`).toBe(true);
    }
    // The unused probe, and its now-empty topic, went.
    expect(after.some((concept) => concept.name === 'Probe concept nobody uses')).toBe(false);
    expect(await db().topic.count({where: {id: probeTopic.id}})).toBe(0);

    // A second upload of the same poster changes nothing: a seed that keeps
    // adding the same rows is one whose writes are silently failing.
    await upload();
    expect(await db().concept.count({where: {topic: {chapterId: chapter.id}}})).toBe(after.length);

    const entry = await db().auditLog.findFirst({
      where: {action: 'roadmap.syllabus_seeded', entityId: chapter.id},
      orderBy: {at: 'desc'},
    });
    expect(entry).not.toBeNull();
  } finally {
    // Only what this test made: the chapter's own seeded rows stay.
    const keepConcepts = new Set(before.map((concept) => concept.id));
    await db().concept.deleteMany({
      where: {topic: {chapterId: chapter.id}, id: {notIn: [...keepConcepts]}},
    });
    await db().topic.deleteMany({where: {chapterId: chapter.id, id: {notIn: [...topicsBefore]}}});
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
  await page.getByRole('heading', {name: 'Advanced Web Designing', level: 3}).click();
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
