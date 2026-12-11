import {readFile} from 'node:fs/promises';
import {expect, test} from '@playwright/test';
import {prisma} from '../../lib/prisma';
import {readProgress} from '../../lib/roadmaps/progress';
import {acceptRoadmapUpload} from '../../lib/roadmaps/service';
import {listKeys} from '../../lib/s3';
import {planSeed} from '../../lib/roadmaps/seed-service';
import {roadmapForStudent, roadmapsForCourse} from '../../lib/roadmaps/viewer';
import {processRoadmapIngest} from '../../worker/processors/roadmap-ingest';

/**
 * The ingest job, against the real services (M10A §3 steps 4–7).
 *
 * In the Playwright project rather than the unit one because it needs all of
 * them: a browser to render the poster, Postgres for the row, Redis for the
 * progress gauge and object storage for the files. The pure parts — the key
 * layout, the page plan, the bundle rules — are unit tests; this is the wiring
 * between them, which is where the mistakes that matter live.
 *
 * What it pins is the **order** at the end of a replacement. A teacher
 * replacing a chapter's poster during a lesson must never leave a student
 * looking at a roadmap that is half gone, so:
 *
 *   - a replacement that renders goes live first, and only then is the old
 *     revision swept;
 *   - a replacement that does not render changes nothing a student can see,
 *     and says why in a sentence a teacher can act on.
 *
 * `.desktop.spec.ts` so only one project picks it up. It opens no page, so a
 * second run would prove nothing — and the two projects run in parallel
 * workers, which would have them both rewriting the same row.
 */

test.describe.configure({mode: 'serial'});

const zip = async (name: string) =>
  new Uint8Array(await readFile(`fixtures/roadmaps/zips/${name}`));

interface Target {
  subjectId: string;
  chapterId: string;
  facultyId: string;
}

async function target(): Promise<Target> {
  const faculty = await prisma.user.findFirstOrThrow({where: {role: 'FACULTY'}});

  // Science's last chapter. Named, not "whichever sorts last": ordering
  // across every subject put this test's roadmaps into Commerce, where the
  // board spec then found a roadmap it had not uploaded.
  const chapter = await prisma.chapter.findFirstOrThrow({
    where: {stream: {code: 'SCI'}},
    orderBy: {number: 'desc'},
  });
  return {subjectId: chapter.subjectId, chapterId: chapter.id, facultyId: faculty.id};
}

async function ingest(where: Target, file: string) {
  const accepted = await acceptRoadmapUpload(where.facultyId, {
    subjectId: where.subjectId,
    chapterId: where.chapterId,
    fileName: file,
    bytes: await zip(file),
  });

  await processRoadmapIngest({
    data: {assetId: accepted.assetId, revision: accepted.revision},
    // The last attempt, so a failure is recorded rather than left pending.
    attemptsMade: 1,
    opts: {attempts: 2},
  } as never);

  const row = await prisma.roadmapAsset.findUniqueOrThrow({where: {id: accepted.assetId}});
  const keys = await listKeys(`roadmaps/${accepted.assetId}/`);
  return {accepted, row, keys};
}

/** Which revision each stored object belongs to. */
function byRevision(keys: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) {
    const revision = key.split('/')[2] ?? '?';
    counts.set(revision, (counts.get(revision) ?? 0) + 1);
  }
  return counts;
}

test('a first upload renders, stores its files and goes live', async () => {
  test.slow();
  const where = await target();

  // Start from nothing, so a re-run of the suite tests the same thing.
  await prisma.roadmapAsset.deleteMany({
    where: {subjectId: where.subjectId, chapterId: where.chapterId},
  });

  const {accepted, row, keys} = await ingest(where, 'ch1-folder.zip');

  expect(row.status, row.failReason ?? '').toBe('LIVE');
  expect(row.revision).toBe(1);
  expect([row.width, row.height]).toEqual([1700, 7900]);
  expect(row.entryFile).toBe('index.html');
  expect(row.warnings).toEqual([]);

  // Both PDFs, from the one render pass.
  expect(row.pdfKey).toBeTruthy();
  expect(row.printPdfKey).toBeTruthy();
  expect(row.pdfKey).not.toBe(row.printPdfKey);
  expect(row.thumbKey).toBeTruthy();

  // The list and the search text are content, and they are stored.
  expect(Array.isArray(row.outline) && row.outline.length).toBe(9);
  expect(Array.isArray(row.searchText) && row.searchText.length).toBeGreaterThan(500);

  // The poster's own files keep their own paths (R-2), and everything we
  // generated sits in the reserved folder beside them.
  expect(keys).toContain(`roadmaps/${accepted.assetId}/1/index.html`);
  expect(keys).toContain(`roadmaps/${accepted.assetId}/1/assets/page.css`);
  // Five generated files beside the poster's own: the upload as it arrived,
  // the thumbnail, the full raster "Print this view" crops from, and the two
  // PDFs. All inside the reserved folder, all under the revision prefix.
  expect(keys.filter((key) => key.includes('/_lms/')).sort()).toEqual(
    [
      `roadmaps/${accepted.assetId}/1/_lms/poster.png`,
      `roadmaps/${accepted.assetId}/1/_lms/roadmap-print.pdf`,
      `roadmaps/${accepted.assetId}/1/_lms/roadmap.pdf`,
      `roadmaps/${accepted.assetId}/1/_lms/source.zip`,
      `roadmaps/${accepted.assetId}/1/_lms/thumb.webp`,
    ].sort(),
  );
  for (const key of keys) expect(key.startsWith(row.storagePrefix), key).toBe(true);

  // The gauge is cleared once the row itself can answer the question.
  expect(await readProgress(accepted.assetId)).toBeNull();
});

test('a replacement goes live before the old revision is swept', async () => {
  test.slow();
  const where = await target();
  const before = await prisma.roadmapAsset.findFirstOrThrow({
    where: {subjectId: where.subjectId, chapterId: where.chapterId},
  });

  const {row, keys} = await ingest(where, 'ch1-folder.zip');

  expect(row.status, row.failReason ?? '').toBe('LIVE');
  expect(row.revision).toBe(before.revision + 1);

  // Nothing of the old revision is left — and the sweep ran after the swap,
  // so there was no moment when the row pointed at files that were gone.
  const counts = byRevision(keys);
  expect(counts.get(String(before.revision)) ?? 0).toBe(0);
  expect(counts.get(String(row.revision))).toBe(9);
});

test('a student still reads a roadmap whose replacement failed', async () => {
  test.slow();
  const where = await target();

  // Put one up, then break it with a replacement that cannot render.
  await ingest(where, 'ch1-folder.zip');
  const {row} = await ingest(where, 'bad-missing-font.zip');
  expect(row.status).toBe('FAILED');

  // The row says the last attempt failed. The revision students read is
  // untouched, so they must still read it — filtering on the status instead
  // of the revision made the roadmap the class had that morning vanish
  // because the teacher's second try was missing a font (D-93).
  const course = await prisma.stream.findFirstOrThrow({where: {code: 'SCI'}});
  const readable = await roadmapsForCourse(course.code);
  expect(readable.map((card) => card.id)).toContain(row.id);

  const view = await roadmapForStudent(course.code, row.id);
  expect(view, 'the viewer still opens it').not.toBeNull();
  expect(view!.outline.length).toBeGreaterThan(0);

  // And a teacher can still read a syllabus out of it. The same filter was
  // in the seeding plan, where it quietly skipped the chapter rather than
  // showing an error — "no live roadmap", about a roadmap students were
  // reading at the time.
  const chapter = await prisma.chapter.findFirstOrThrow({
    where: {id: row.chapterId ?? undefined},
    select: {id: true},
  });
  const plan = await planSeed(chapter.id);
  expect(plan, 'a syllabus can still be read from it').not.toBeNull();
});

test('a replacement that cannot render leaves the live one alone', async () => {
  test.slow();
  const where = await target();
  const before = await prisma.roadmapAsset.findFirstOrThrow({
    where: {subjectId: where.subjectId, chapterId: where.chapterId},
  });

  // Its font is named only inside the page's own script data, so nothing
  // short of rendering it finds this.
  const {row, keys} = await ingest(where, 'bad-missing-font.zip');

  expect(row.status).toBe('FAILED');
  expect(row.failReason).toContain('needs a file that is not in the upload');
  expect(row.failReason).toContain('.woff2');

  // Everything a student reads is exactly as it was.
  expect(row.revision).toBe(before.revision);
  expect(row.pdfKey).toBe(before.pdfKey);
  expect(row.printPdfKey).toBe(before.printPdfKey);
  expect(row.width).toBe(before.width);

  const counts = byRevision(keys);
  expect(counts.get(String(before.revision)), 'the live revision is untouched').toBe(9);
  // And the dead one leaves nothing behind, so five bad tries do not leave
  // five copies of a zip nobody will read.
  expect(counts.get(String(before.revision + 1)) ?? 0).toBe(0);
});
