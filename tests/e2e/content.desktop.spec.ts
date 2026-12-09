import {zipSync} from 'fflate';
import {expect, test} from '@playwright/test';
import {DEMO, db, signIn, signOut, submit} from './helpers/auth';
import {samplePdf} from '../helpers/sample-pdf';

/**
 * M4 — content slots, uploads and who may read a file (spec §12.3, §13.4, §16).
 *
 * A file a teacher uploads is private until they publish it, and private to
 * the stream it was filed under even then. Those two sentences are the whole
 * point of `/api/content/[id]`, so the spec proves them from the student's
 * side — by asking for the bytes, not by looking at a page that hides a link.
 */

test.describe.configure({mode: 'serial'});

const CONCEPT_CODE = 'SCI-1.1.1';
const TITLE_PREFIX = 'E2E explanation';

interface Fixture {
  streamId: string;
  chapterId: string;
  chapterName: string;
  conceptId: string;
}

/**
 * Ids come from the database, never from this file. A seeded cuid is not a
 * fact about the product, and hard-coding one turns `pnpm db:reset` into a
 * broken suite.
 */
async function fixture(): Promise<Fixture> {
  const concept = await db().concept.findFirst({
    where: {code: CONCEPT_CODE, version: {status: 'ACTIVE'}},
    include: {topic: {include: {chapter: true}}},
  });
  if (!concept) throw new Error(`The seed has no ${CONCEPT_CODE}; run pnpm db:reset`);

  return {
    streamId: concept.topic.chapter.streamId,
    chapterId: concept.topic.chapter.id,
    chapterName: concept.topic.chapter.name,
    conceptId: concept.id,
  };
}

/** Named after the chapter and concept they belong to (spec §13.4). */
const ZIP_FILES = ['SCI-1_chapter-notes.pdf', 'SCI-1.1.1_mindmap.pdf'] as const;
const ZIP_JUNK = 'thumbs-and-notes.pdf';
/** A file with no title of its own is filed under its name, less the extension. */
const ZIP_TITLES = ZIP_FILES.map((name) => name.replace(/\.pdf$/, ''));

/**
 * Empties the slots these tests fill, whatever is in them.
 *
 * Not only this run's files: a development database collects demo content, and
 * a test that asserts on an empty slot has to be the one that empties it.
 */
async function cleanUp(): Promise<void> {
  const {chapterId, conceptId} = await fixture();
  await db().contentItem.deleteMany({
    where: {
      OR: [
        {title: {startsWith: TITLE_PREFIX}},
        {title: {in: ZIP_TITLES}},
        {conceptId, slot: {in: ['CONCEPT_EXPLANATION', 'CONCEPT_MINDMAP']}},
        {chapterId, slot: 'CHAPTER_NOTES'},
      ],
    },
  });
}

test('a teacher uploads and publishes a file, and only the right student can read it', async ({
  page,
}) => {
  // Five sign-ins across three routes, plus an upload. Against a cold
  // `next dev` the compiles alone can eat the default budget.
  test.slow();

  await cleanUp();
  const {streamId, chapterName} = await fixture();
  const title = `${TITLE_PREFIX} ${Date.now().toString().slice(-6)}`;

  try {
    // --- A teacher fills a slot -------------------------------------------
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(`/f/content?stream=${streamId}`);
    await expect(page.getByRole('heading', {name: 'Syllabus content'})).toBeVisible();

    await page.getByRole('button', {name: new RegExp(`1 ${chapterName}`)}).click();

    const slot = page
      .getByRole('row')
      .filter({hasText: CONCEPT_CODE})
      .filter({hasText: 'Explanation'});
    await expect(slot).toBeVisible();
    await expect(slot.getByText('Missing')).toBeVisible();

    await slot.getByRole('button', {name: 'Upload'}).click();
    // Both dialogs are mounted; this is the one that takes a document.
    await page.locator('input[type=file][accept*=".pdf"]').setInputFiles({
      name: 'sci-1-1-1-explanation.pdf',
      mimeType: 'application/pdf',
      buffer: await samplePdf(['Explanation', 'A sample explanation for the e2e run.']),
    });
    await page.getByRole('textbox', {name: 'Title'}).fill(title);
    await submit(page, page.getByRole('button', {name: 'Upload', exact: true}).last());

    await expect(slot.getByText(title)).toBeVisible();
    await expect(slot.getByText('Draft')).toBeVisible();

    const item = await db().contentItem.findFirst({where: {title}});
    expect(item?.slot).toBe('CONCEPT_EXPLANATION');
    expect(item?.mime).toBe('application/pdf');
    expect(item?.status).toBe('DRAFT');
    const id = item?.id ?? '';

    // --- A draft is nobody's but the teacher's ----------------------------
    // Signed in, right stream, right standard — and still refused, because the
    // teacher has not published it. 404 rather than 403: a student has no
    // business learning that the file exists.
    await signOut(page);
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    expect((await page.request.get(`/api/content/${id}`)).status()).toBe(404);

    // --- Publish -----------------------------------------------------------
    await signOut(page);
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(`/f/content?stream=${streamId}`);
    await page.getByRole('button', {name: new RegExp(`1 ${chapterName}`)}).click();
    await submit(page, slot.getByRole('button', {name: 'Publish', exact: true}));
    await expect(slot.getByText('Published')).toBeVisible();

    // --- The student it was meant for --------------------------------------
    await signOut(page);
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/syllabus/SCI-1?concept=${CONCEPT_CODE}`);

    const viewer = page.locator(`iframe[src="/api/content/${id}"]`);
    await expect(viewer).toBeVisible();

    const served = await page.request.get(`/api/content/${id}`);
    expect(served.status()).toBe(200);
    expect(served.headers()['content-type']).toContain('application/pdf');
    // Published, but not downloadable: the header offers it for reading only.
    expect(served.headers()['content-disposition']).toContain('inline');
    expect(
      (await page.request.get(`/api/content/${id}?download=1`)).headers()['content-disposition'],
    ).toContain('inline');

    // --- Everybody else ----------------------------------------------------
    await signOut(page);
    await signIn(page, DEMO.commerce.loginId, DEMO.commerce.password);
    expect((await page.request.get(`/api/content/${id}`)).status()).toBe(404);
    // And not through the page either: a chapter is looked up inside the
    // student's own syllabus, so another stream's code is simply not there.
    expect((await page.request.get('/s/syllabus/SCI-1')).status()).toBe(404);

    await signOut(page);
    expect((await page.request.get(`/api/content/${id}`)).status()).toBe(401);
  } finally {
    await cleanUp();
  }
});

test('a ZIP fills the slots its file names point at, and says what it could not place', async ({
  page,
}) => {
  await cleanUp();
  const {streamId} = await fixture();

  try {
    const pdf = await samplePdf(['Bulk upload sample']);
    const archive = Buffer.from(
      zipSync({
        [ZIP_FILES[0]]: new Uint8Array(pdf),
        [ZIP_FILES[1]]: new Uint8Array(pdf),
        // A file a teacher dropped in by mistake. It is reported, not ignored:
        // silently swallowing it is how a chapter ends up missing its notes.
        [ZIP_JUNK]: new Uint8Array(pdf),
      }),
    );

    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(`/f/content?stream=${streamId}`);

    await page.getByRole('button', {name: 'Bulk upload ZIP'}).click();
    await page
      .locator('input[type=file][accept*=".zip"]')
      .setInputFiles({name: 'content.zip', mimeType: 'application/zip', buffer: archive});
    await submit(page, page.getByRole('button', {name: 'Upload archive'}));

    await expect(page.getByText('2 uploaded · 0 replaced · 1 skipped')).toBeVisible();
    await expect(page.getByText(new RegExp(`${ZIP_JUNK} —`))).toBeVisible();

    const placed = await db().contentItem.findMany({
      where: {title: {in: ZIP_TITLES}},
      select: {title: true, slot: true, chapterId: true, conceptId: true},
    });
    expect(placed).toHaveLength(2);

    const notes = placed.find((item) => item.title === ZIP_TITLES[0]);
    expect(notes?.slot).toBe('CHAPTER_NOTES');
    expect(notes?.chapterId).not.toBeNull();
    expect(notes?.conceptId).toBeNull();

    const mindMap = placed.find((item) => item.title === ZIP_TITLES[1]);
    expect(mindMap?.slot).toBe('CONCEPT_MINDMAP');
    expect(mindMap?.conceptId).not.toBeNull();
  } finally {
    await cleanUp();
  }
});

test('an eleventh-standard student sees Coming soon instead of a syllabus', async ({page}) => {
  await signIn(page, DEMO.eleventh.loginId, DEMO.eleventh.password);

  await page.goto('/s/syllabus');
  await expect(page.getByRole('heading', {name: 'Coming soon'})).toBeVisible();

  // Including on a chapter that does exist, under a different standard.
  await page.goto('/s/syllabus/SCI-1');
  await expect(page.getByRole('heading', {name: 'Coming soon'})).toBeVisible();
});
