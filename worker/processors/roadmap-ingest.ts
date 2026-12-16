import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Job} from 'bullmq';
import type {Prisma} from '@prisma/client';
import {type Browser, chromium} from 'playwright';
import {AUDIT, audit} from '../../lib/audit';
import {logger} from '../../lib/logger';
import {prisma} from '../../lib/prisma';
import {deleteObject, getObject, listKeys, putObject} from '../../lib/s3';
import {
  type Bundle,
  readZipBundle,
  refusalMessage,
  singleFileBundle,
} from '../../lib/roadmaps/bundle';
import {clearProgress, setProgress} from '../../lib/roadmaps/progress';
import {applySeed} from '../../lib/roadmaps/seed-service';
import type {RoadmapIngestJob} from '../../lib/roadmaps/queue';
import {renderRoadmap} from '../../lib/roadmaps/render';
import {replaceRevision, revisionPrefix} from '../../lib/roadmaps/revisions';
import {bundleFileKey, roadmapKeys} from '../../lib/roadmaps/storage';

/**
 * Rendering an uploaded roadmap (M10A §3 steps 4–7).
 *
 * The whole of the slow work: open the poster in a real browser, read its
 * concept list and search text, photograph it, make the two PDFs, write
 * everything to storage, and only then point the row at the new revision.
 *
 * The order at the end is the part worth being careful about. The new
 * revision's files are all written **before** the row changes, and the old
 * revision's files are swept **after** — so a student mid-page always has a
 * complete roadmap to look at, either the old one or the new one, and never
 * a row pointing at files that are half there (`revisions.ts`).
 *
 * A failure is a sentence on the screen, not a stack trace: a teacher can act
 * on "The page needs a file that is not in the upload: assets/poster.woff2"
 * and can do nothing at all with a TypeError.
 */

const MIME: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  gif: 'image/gif',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

function mimeFor(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';
  return MIME[extension] ?? 'application/octet-stream';
}

/** What the footer of every printed page says. */
function printTitle(chapterNumber: number | null, chapterName: string | null): string {
  if (chapterName === null) return 'Complete syllabus';
  return chapterNumber === null ? chapterName : `Chapter ${chapterNumber} · ${chapterName}`;
}

interface FailInput {
  assetId: string;
  /** The revision that failed. */
  revision: number;
  reason: string;
  actorId: string;
}

async function fail({assetId, revision, reason, actorId}: FailInput): Promise<void> {
  // The live revision's columns are untouched: a teacher whose replacement
  // failed still has the roadmap that was working this morning.
  const row = await prisma.roadmapAsset.update({
    where: {id: assetId},
    data: {status: 'FAILED', failReason: reason},
  });

  // And the half-written revision goes, so a chapter somebody uploads to five
  // times before getting the zip right does not keep five dead copies.
  //
  // The guard is the point, and it reads the row **back** rather than trusting
  // a number from the top of the job. Those two differ in exactly the case
  // that matters: if the swap succeeded and something after it threw — the
  // audit write, say — then this revision is the live one, and a stale
  // "liveRevision" captured before the swap would have said otherwise and
  // deleted the roadmap out from under every student reading it.
  if (revision !== row.revision) {
    const prefix = revisionPrefix(assetId, revision);
    try {
      for (const key of await listKeys(prefix)) {
        if (key.startsWith(prefix)) await deleteObject(key);
      }
    } catch (error: unknown) {
      // Orphans cost storage. Not being able to say what went wrong costs a
      // teacher their afternoon, so the failure above is already recorded.
      logger.warn('roadmap.failed_sweep_incomplete', {
        assetId,
        revision,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  await clearProgress(assetId);
  await audit({
    actorId,
    action: AUDIT.roadmapFailed,
    entity: 'RoadmapAsset',
    entityId: assetId,
    after: {reason},
  });
  logger.warn('roadmap.ingest_failed', {assetId, reason});
}

export async function processRoadmapIngest(job: Job<RoadmapIngestJob>): Promise<void> {
  const {assetId, revision} = job.data;

  const asset = await prisma.roadmapAsset.findUnique({where: {id: assetId}});
  if (!asset) {
    // Deleted while it queued. A finished job, not a failure to retry.
    logger.info('roadmap.ingest_asset_gone', {assetId});
    return;
  }
  if (!asset.sourceKey) {
    await fail({
      assetId,
      revision,
      reason: 'The upload could not be found. Upload it again.',
      actorId: asset.uploadedById,
    });
    return;
  }

  const chapter = asset.chapterId
    ? await prisma.chapter.findUnique({where: {id: asset.chapterId}})
    : null;

  await setProgress(assetId, 8, 'reading the upload');

  let bundle: Bundle;
  try {
    const bytes = await getObject(asset.sourceKey);
    const parsed = /\.zip$/i.test(asset.sourceKey)
      ? readZipBundle(bytes)
      : singleFileBundle('index.html', bytes);
    if (!parsed.ok) {
      await fail({
        assetId,
        revision,
        reason: refusalMessage(parsed.refusal),
        actorId: asset.uploadedById,
      });
      return;
    }
    bundle = parsed.bundle;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('roadmap.source_unreadable', {assetId, error: message});
    await fail({
      assetId,
      revision,
      reason: 'The upload could not be read. Upload it again.',
      actorId: asset.uploadedById,
    });
    return;
  }

  const root = await mkdtemp(join(tmpdir(), `roadmap-${assetId}-`));
  let browser: Browser | null = null;

  try {
    browser = await chromium.launch();
    const outcome = await renderRoadmap(browser, bundle, root, {
      title: printTitle(chapter?.number ?? null, chapter?.name ?? null),
      onProgress: (percent, step) => {
        // Rendering is most of the wait, so it owns most of the bar: the
        // writing that follows is quick and predictable.
        void setProgress(assetId, 8 + percent * 0.8, step);
      },
    });

    if (!outcome.ok) {
      await fail({
        assetId,
        revision,
        reason: outcome.reason,
        actorId: asset.uploadedById,
      });
      return;
    }

    const rendered = outcome.rendered;
    const keys = roadmapKeys(assetId, revision);

    await setProgress(assetId, 90, 'storing the files');

    // The poster's own files keep their own paths — the page fetches them by
    // those paths, and rewriting them would be altering the poster (R-2).
    for (const [path, bytes] of Object.entries(bundle.files)) {
      await putObject(bundleFileKey(assetId, revision, path), bytes, mimeFor(path));
    }
    await putObject(keys.thumb, rendered.thumbnail, 'image/webp');
    await putObject(keys.raster, rendered.raster, 'image/png');
    if (rendered.pdf) await putObject(keys.pdf, rendered.pdf, 'application/pdf');
    if (rendered.printPdf) await putObject(keys.printPdf, rendered.printPdf, 'application/pdf');

    await setProgress(assetId, 96, 'publishing');

    const previousRevision = asset.revision > 0 ? asset.revision : null;
    const swept = await replaceRevision({
      assetId,
      previousRevision,
      goLive: async () => {
        await prisma.roadmapAsset.update({
          where: {id: assetId},
          data: {
            status: 'LIVE',
            revision,
            storagePrefix: keys.prefix,
            entryFile: bundle.entryFile,
            width: rendered.width,
            height: rendered.height,
            thumbKey: keys.thumb,
            pdfKey: rendered.pdf ? keys.pdf : null,
            printPdfKey: rendered.printPdf ? keys.printPdf : null,
            // Prisma's Json input takes an object or an array of them; a
            // typed array of interfaces has no index signature, which is a
            // TypeScript shape question and not a storage one.
            outline: rendered.outline as unknown as Prisma.InputJsonValue,
            searchText: rendered.searchText as unknown as Prisma.InputJsonValue,
            warnings: rendered.warnings,
            failReason: null,
          },
        });
      },
      storage: {
        list: (prefix) => listKeys(prefix),
        remove: (key) => deleteObject(key),
      },
    });

    await clearProgress(assetId);

    logger.info('roadmap.ingested', {
      assetId,
      revision,
      size: `${rendered.width}x${rendered.height}`,
      concepts: rendered.diagnostics.kept,
      method: rendered.diagnostics.method,
      sweptFiles: swept.deleted,
      orphans: swept.leftBehind.length,
      warnings: rendered.warnings.length,
    });

    await audit({
      actorId: asset.uploadedById,
      action: AUDIT.roadmapRendered,
      entity: 'RoadmapAsset',
      entityId: assetId,
      after: {
        revision,
        width: rendered.width,
        height: rendered.height,
        concepts: rendered.diagnostics.kept,
        method: rendered.diagnostics.method,
        printPages: rendered.printPlan.length,
        warnings: rendered.warnings,
      },
    });

    // The chapter's topics and concepts come from its roadmap, every time
    // one goes live (D-123): there is no syllabus screen to keep in step.
    // A seed that fails leaves the roadmap live — students can read it —
    // and says so in the log rather than failing a render that worked.
    if (chapter) {
      try {
        const seeded = await applySeed(asset.uploadedById, chapter.id);
        logger.info('roadmap.syllabus_seeded', {assetId, chapterId: chapter.id, ...seeded});
      } catch (error: unknown) {
        logger.warn('roadmap.syllabus_seed_failed', {
          assetId,
          chapterId: chapter.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('roadmap.ingest_threw', {assetId, revision, error: message});
    // BullMQ retries once. The row is only told it failed when nothing else
    // will try — otherwise a teacher reads FAILED while a retry is pending.
    if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
      await fail({
        assetId,
        revision,
        reason: 'That roadmap could not be rendered.',
        actorId: asset.uploadedById,
      });
    }
    throw error;
  } finally {
    await browser?.close().catch(() => undefined);
    await rm(root, {recursive: true, force: true}).catch(() => undefined);
  }
}
