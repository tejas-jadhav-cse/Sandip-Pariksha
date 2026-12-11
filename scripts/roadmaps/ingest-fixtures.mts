import {readFile} from 'node:fs/promises';
import {prisma} from '../../lib/prisma';
import {acceptRoadmapUpload} from '../../lib/roadmaps/service';
import {processRoadmapIngest} from '../../worker/processors/roadmap-ingest';

/**
 * Puts the seven real posters into the development database (M10A §3).
 *
 * There is no faculty screen until H6, so without this there is nothing for
 * the student viewer to show and nothing to look at while building it. It
 * does what the upload route and the worker would do, in one process:
 * accept each file, render it, store it, publish it.
 *
 * Idempotent, and it has to be — `pnpm db:reset` wipes the rows, and a
 * script you can only run once is a script nobody runs. Re-running replaces
 * each roadmap with a fresh revision and sweeps the old one, exactly as a
 * teacher re-uploading would.
 *
 *   pnpm roadmaps:fixtures
 *
 * Development only. These are the owner's own posters, used as fixtures.
 */

interface Poster {
  file: string;
  /** Null for the subject's complete-syllabus map. */
  chapterNumber: number | null;
}

const POSTERS: Poster[] = [
  {file: 'XII-Sci-Complete-Syllabus.html', chapterNumber: null},
  {file: 'XII-Sci-Ch1.html', chapterNumber: 1},
  {file: 'XII-Sci-Ch2.html', chapterNumber: 2},
  {file: 'XII-Sci-Ch3.html', chapterNumber: 3},
  {file: 'XII-Sci-Ch4.html', chapterNumber: 4},
  {file: 'XII-Sci-Ch5.html', chapterNumber: 5},
  {file: 'XII-Sci-Ch6.html', chapterNumber: 6},
];

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('These are development fixtures. Not in production.');
  }

  const science = await prisma.stream.findUnique({where: {code: 'SCI'}});
  if (!science) throw new Error('No Science course. Run `pnpm db:seed` first.');

  const subject = await prisma.subject.findFirst({where: {courseId: science.id}});
  if (!subject) throw new Error('Science has no subject. Run `pnpm db:seed` first.');

  const faculty = await prisma.user.findFirst({where: {role: 'FACULTY'}});
  if (!faculty) throw new Error('No faculty account. Run `pnpm db:seed` first.');

  const chapters = await prisma.chapter.findMany({where: {subjectId: subject.id}});
  const byNumber = new Map(chapters.map((row) => [row.number, row]));

  console.log(`Subject: ${subject.name} (${chapters.length} chapters)\n`);

  for (const poster of POSTERS) {
    const label =
      poster.chapterNumber === null ? 'Complete syllabus' : `Chapter ${poster.chapterNumber}`;
    const chapter = poster.chapterNumber === null ? null : byNumber.get(poster.chapterNumber);
    if (poster.chapterNumber !== null && !chapter) {
      console.log(`${label.padEnd(18)} SKIPPED — no such chapter in the syllabus`);
      continue;
    }

    const bytes = new Uint8Array(await readFile(`fixtures/roadmaps/html/${poster.file}`));
    const started = Date.now();

    const accepted = await acceptRoadmapUpload(faculty.id, {
      subjectId: subject.id,
      chapterId: chapter?.id ?? null,
      fileName: poster.file,
      bytes,
    });

    // The worker is not necessarily running, and waiting on it would make
    // this script depend on a process somebody has to remember to start.
    await processRoadmapIngest({
      data: {assetId: accepted.assetId, revision: accepted.revision},
      attemptsMade: 1,
      opts: {attempts: 2},
    } as never);

    const row = await prisma.roadmapAsset.findUniqueOrThrow({where: {id: accepted.assetId}});
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    if (row.status !== 'LIVE') {
      console.log(`${label.padEnd(18)} ${row.status} — ${row.failReason ?? 'no reason given'}`);
      continue;
    }

    const roots = Array.isArray(row.outline) ? row.outline.length : 0;
    const lines = Array.isArray(row.searchText) ? row.searchText.length : 0;
    console.log(
      `${label.padEnd(18)} LIVE  rev ${row.revision}  ${row.width}x${row.height}  ` +
        `${roots} branches  ${lines} lines  ${seconds}s` +
        (row.warnings.length > 0 ? `  (${row.warnings.length} warning)` : ''),
    );
  }

  const live = await prisma.roadmapAsset.count({where: {subjectId: subject.id, status: 'LIVE'}});
  console.log(`\n${live} roadmaps live. Open /s/roadmap to read them.`);
}

try {
  await main();
} finally {
  await prisma.$disconnect();
  // The BullMQ queue connection the upload opens keeps the process alive.
  process.exit(0);
}
