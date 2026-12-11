import {type Page, expect, test} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';

/**
 * The Syllabus Roadmap (M10A §7.1, step R5).
 *
 * The one thing worth a browser here is the loop a student actually lives in:
 * find a topic, tick it, and have the tick still be there tomorrow. The
 * layout and the roll-up arithmetic are unit-tested; what cannot be is that
 * the click, the write, the roll-up and the reload all agree.
 *
 * The test publishes a small roadmap of its own at the next revision rather
 * than leaning on whatever posters this database happens to hold, so the
 * labels it looks for are known, and takes it away afterwards.
 */

test.describe.configure({mode: 'serial'});

const PREFIX = 'sci/ch1/e2e-roadmap';
const LEAVES = ['Alpha leaf', 'Beta leaf', 'Gamma leaf'];

let documentId = '';
let chapterDocumentId = '';

/**
 * Waits for the screen to be alive, not merely drawn.
 *
 * The nodes are server-rendered before the client bundle lands, so a click
 * in that window does nothing at all — and on a dev server compiling a route
 * for the first time that window is seconds wide.
 */
async function open(page: Page, url = '/s/roadmap'): Promise<void> {
  await page.goto(url);
  await expect(page.locator('[data-roadmap-ready="true"]')).toBeAttached();
}

test.beforeAll(async () => {
  const prisma = db();
  const stream = await prisma.stream.findUniqueOrThrow({where: {code: 'SCI'}});
  const faculty = await prisma.user.findUniqueOrThrow({where: {loginId: DEMO.faculty.loginId}});

  const highest = await prisma.roadmapDocument.findFirst({
    where: {streamId: stream.id, kind: 'COMPLETE', chapterId: null},
    orderBy: {revision: 'desc'},
    select: {revision: true},
  });

  const created = await prisma.roadmapDocument.create({
    data: {
      streamId: stream.id,
      kind: 'COMPLETE',
      chapterId: null,
      revision: (highest?.revision ?? 0) + 1,
      status: 'LIVE',
      title: 'E2E complete syllabus',
      sourceKey: 'roadmaps/e2e/source.pdf',
      sourceSha256: 'e2e',
      width: 1000,
      height: 4000,
      imageWidth: 2000,
      imageHeight: 8000,
      dziPrefix: 'roadmaps/e2e/tiles',
      creditsBox: {x: 0, y: 3900, w: 1000, h: 60},
      creditsText: 'Tejas Jadhav · Sai Kannadkar',
      uploadedById: faculty.id,
      publishedAt: new Date(),
    },
  });
  documentId = created.id;

  const chapter = await prisma.roadmapNode.create({
    data: {
      documentId,
      key: 'sci/ch1',
      level: 'CHAPTER',
      label: 'Advanced Web Designing',
      box: {x: 400, y: 100, w: 200, h: 40},
      order: 0,
    },
  });

  const section = await prisma.roadmapNode.create({
    data: {
      documentId,
      key: PREFIX,
      parentId: chapter.id,
      level: 'SECTION',
      sectionCode: '1.1',
      label: 'Roadmap under test',
      side: 'R',
      box: {x: 700, y: 140, w: 140, h: 40},
      order: 1,
    },
  });

  for (const [index, label] of LEAVES.entries()) {
    await prisma.roadmapNode.create({
      data: {
        documentId,
        key: `${PREFIX}/${label.toLowerCase().replace(/\s+/g, '-')}`,
        parentId: section.id,
        level: 'LEAF',
        label,
        side: 'R',
        box: {x: 900, y: 150 + index * 50, w: 120, h: 40},
        order: 2 + index,
      },
    });
  }

  // A chapter poster whose sub-nodes carry the SAME keys as the complete
  // map's leaves. That is what makes a tick on one show on the other (R-4),
  // and it is the thing worth proving in a browser.
  const chapterRow = await prisma.chapter.findFirstOrThrow({
    where: {streamId: stream.id, number: 1, version: {status: 'ACTIVE'}},
    select: {id: true},
  });
  const highestChapter = await prisma.roadmapDocument.findFirst({
    where: {streamId: stream.id, kind: 'CHAPTER', chapterId: chapterRow.id},
    orderBy: {revision: 'desc'},
    select: {revision: true},
  });

  const poster = await prisma.roadmapDocument.create({
    data: {
      streamId: stream.id,
      kind: 'CHAPTER',
      chapterId: chapterRow.id,
      revision: (highestChapter?.revision ?? 0) + 1,
      status: 'LIVE',
      title: 'E2E chapter poster',
      sourceKey: 'roadmaps/e2e-chapter/source.pdf',
      sourceSha256: 'e2e-chapter',
      width: 1000,
      height: 4000,
      imageWidth: 2000,
      imageHeight: 8000,
      dziPrefix: 'roadmaps/e2e-chapter/tiles',
      creditsBox: {x: 0, y: 3900, w: 1000, h: 60},
      creditsText: 'Tejas Jadhav · Sai Kannadkar',
      declaredCounts: {branches: 1, topics: 1, subNodes: 3},
      foundCounts: {branches: 1, topics: 1, subNodes: 3},
      uploadedById: faculty.id,
      publishedAt: new Date(),
    },
  });
  chapterDocumentId = poster.id;

  const posterSection = await prisma.roadmapNode.create({
    data: {
      documentId: chapterDocumentId,
      key: PREFIX,
      level: 'SECTION',
      sectionCode: '1.1',
      label: 'Roadmap under test',
      summary: 'The branch this test works through.',
      box: {x: 300, y: 200, w: 220, h: 80},
      order: 0,
    },
  });

  for (const [index, label] of LEAVES.entries()) {
    await prisma.roadmapNode.create({
      data: {
        documentId: chapterDocumentId,
        key: `${PREFIX}/${label.toLowerCase().replace(/\s+/g, '-')}`,
        parentId: posterSection.id,
        level: 'SUBNODE',
        label,
        summary: `What ${label} is for.`,
        box: {x: 600, y: 200 + index * 120, w: 240, h: 100},
        order: 1 + index,
      },
    });
  }

  await prisma.roadmapCallout.create({
    data: {
      documentId: chapterDocumentId,
      nodeId: posterSection.id,
      kind: 'EXAM_TIP',
      text: 'Asked as fill-in-the-blanks every year.',
      box: {x: 300, y: 300, w: 220, h: 40},
    },
  });

  await prisma.nodeProgress.deleteMany({where: {key: {startsWith: PREFIX}}});
});

test.afterAll(async () => {
  const prisma = db();
  await prisma.nodeProgress.deleteMany({where: {key: {startsWith: PREFIX}}});
  if (chapterDocumentId) {
    await prisma.roadmapDocument.delete({where: {id: chapterDocumentId}});
  }
  if (documentId) await prisma.roadmapDocument.delete({where: {id: documentId}});
});

test.describe('a student', () => {
  test('reads the syllabus as a map, an outline and the poster itself', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await open(page);

    await expect(page.getByRole('heading', {name: 'Syllabus Roadmap'})).toBeVisible();
    // R-1: the creators are named as text, not only inside the artwork.
    await expect(page.getByText('Tejas Jadhav · Sai Kannadkar')).toBeVisible();
    await expect(page.getByText('0% done · 0 of 3 topics')).toBeVisible();

    // The chapter strip carries the board marks, read from the blueprint.
    await expect(page.getByText('Chapter 1', {exact: true})).toBeVisible();
    await expect(page.getByText('20 marks', {exact: true})).toBeVisible();

    for (const view of ['List', 'Original poster', 'Map']) {
      await page.getByRole('radio', {name: view, exact: true}).click();
      await expect(page.getByRole('radio', {name: view, exact: true})).toBeChecked();
    }
  });

  test('ticks a topic off, and it is still ticked after a reload', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await open(page);

    await page.getByRole('button', {name: 'Alpha leaf, Not started'}).click();
    await expect(page.getByRole('heading', {name: 'Alpha leaf'})).toBeVisible();
    // The drawer says where the topic sits, from the poster's own labels.
    await expect(page.getByText('Advanced Web Designing › 1.1 Roadmap under test')).toBeVisible();

    await page.getByRole('radio', {name: /Done/}).check();
    await expect(page.getByText('33% done · 1 of 3 topics')).toBeVisible();
    await expect(page.getByText('Done 1', {exact: true})).toBeVisible();

    await page.reload();
    await expect(page.getByText('33% done · 1 of 3 topics')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Alpha leaf, Done'})).toBeVisible();

    expect(
      await db().nodeProgress.count({where: {key: `${PREFIX}/alpha-leaf`, status: 'DONE'}}),
    ).toBe(1);
  });

  test('keeps a skipped topic out of the percentage but still counts it', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await open(page);

    // The keyboard, as on roadmap.sh: select a node, then press the letter.
    await page.getByRole('button', {name: 'Beta leaf, Not started'}).click();
    await page.keyboard.press('s');

    await expect(page.getByText('Skipped 1', {exact: true})).toBeVisible();
    // One done of the two that are left, not of all three.
    await expect(page.getByText('50% done · 1 of 3 topics')).toBeVisible();
  });

  test('can take a tick back', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await open(page, `/s/roadmap?node=${encodeURIComponent(`${PREFIX}/alpha-leaf`)}`);

    await expect(page.getByRole('heading', {name: 'Alpha leaf'})).toBeVisible();
    await page.getByRole('radio', {name: 'Not started', exact: true}).check();

    await expect(page.getByText('0% done · 0 of 3 topics')).toBeVisible();
    expect(await db().nodeProgress.count({where: {key: `${PREFIX}/alpha-leaf`}})).toBe(0);
  });
});

test.describe('another stream', () => {
  test('does not see the Science roadmap', async ({page}) => {
    await signIn(page, DEMO.commerce.loginId, DEMO.commerce.password);
    await page.goto('/s/roadmap');

    await expect(page.getByText('Your faculty has not published the roadmap yet.')).toBeVisible();
    await expect(page.getByText('Alpha leaf')).toHaveCount(0);
  });

  test('cannot read its poster through the file routes either', async ({page}) => {
    await signIn(page, DEMO.commerce.loginId, DEMO.commerce.password);

    expect((await page.request.get(`/api/roadmaps/${documentId}/original.pdf`)).status()).toBe(404);
    expect((await page.request.get(`/api/roadmaps/${documentId}/minimap.webp`)).status()).toBe(404);
    expect((await page.request.get(`/api/roadmaps/${documentId}/tiles/poster.dzi`)).status()).toBe(
      404,
    );
  });

  test('cannot tick a topic that is not in its own roadmap', async ({page}) => {
    await signIn(page, DEMO.commerce.loginId, DEMO.commerce.password);

    const response = await page.request.put('/api/roadmaps/progress', {
      data: {key: `${PREFIX}/alpha-leaf`, status: 'DONE'},
      headers: {origin: new URL(page.url()).origin},
    });
    expect(response.status()).toBe(400);
    expect(await db().nodeProgress.count({where: {key: `${PREFIX}/alpha-leaf`}})).toBe(0);
  });
});

test.describe('a Std 11 student', () => {
  test('still sees Coming soon', async ({page}) => {
    await signIn(page, DEMO.eleventh.loginId, DEMO.eleventh.password);
    await page.goto('/s/roadmap');

    await expect(page.getByText(/Coming soon/i).first()).toBeVisible();
  });
});

test.describe('the chapter roadmaps', () => {
  test('lists every chapter and says which one to revise next', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s/roadmaps');

    await expect(page.getByRole('heading', {name: 'Chapter Roadmaps'})).toBeVisible();
    await expect(page.getByRole('heading', {name: /Chapter 1 · /})).toBeVisible();
    await expect(page.getByText('PLAN MY REVISION')).toBeVisible();
    // R-1: named on the card as well as on the poster.
    await expect(page.getByText('Tejas Jadhav · Sai Kannadkar').first()).toBeVisible();
    // A chapter with no poster yet says so rather than disappearing.
    await expect(page.getByText('Coming soon').first()).toBeVisible();
  });

  test('a tick on the chapter poster shows on the syllabus roadmap', async ({page}) => {
    // From a clean slate: the tests above leave ticks behind on purpose.
    await db().nodeProgress.deleteMany({where: {key: {startsWith: PREFIX}}});

    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await open(page, '/s/roadmaps/1');

    await expect(page.getByRole('heading', {name: /Chapter 1 · /})).toBeVisible();
    await expect(page.getByText('1 branches · 1 topics · 3 sub-nodes')).toBeVisible();

    // The outline rather than the poster: this database has no tiles for a
    // fixture document, and the outline is a first-class view (§7.3).
    await page.getByRole('radio', {name: 'List', exact: true}).click();
    await page.getByRole('treeitem', {name: /Gamma leaf/}).click();

    await expect(page.getByRole('heading', {name: 'Gamma leaf'})).toBeVisible();
    await page.getByRole('radio', {name: /Done/}).check();
    await expect(page.getByText('33% done · 1 of 3 topics')).toBeVisible();

    // The same key on the complete map, so the tick is already there.
    await open(page);
    await expect(page.getByRole('button', {name: 'Gamma leaf, Done'})).toBeVisible();

    expect(
      await db().nodeProgress.count({where: {key: `${PREFIX}/gamma-leaf`, status: 'DONE'}}),
    ).toBe(1);
  });

  test('shows the poster\u2019s own exam tips', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await open(page, '/s/roadmaps/1');

    await page.getByRole('button', {name: 'Tips and tricks (1)'}).click();
    await expect(page.getByText('Asked as fill-in-the-blanks every year.')).toBeVisible();
  });

  test('a commerce student cannot open a science chapter', async ({page}) => {
    await signIn(page, DEMO.commerce.loginId, DEMO.commerce.password);
    expect((await page.request.get('/s/roadmaps/1')).status()).toBe(404);
  });
});
