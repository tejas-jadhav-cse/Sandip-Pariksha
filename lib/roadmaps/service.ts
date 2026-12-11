import {AUDIT, audit} from '../audit';
import {logger} from '../logger';
import {prisma} from '../prisma';
import {putObject} from '../s3';
import {
  MAX_BUNDLE_BYTES,
  type Bundle,
  missingReferences,
  readZipBundle,
  refusalMessage,
  singleFileBundle,
} from './bundle';
import {setProgress} from './progress';
import {enqueueRoadmapIngest} from './queue';
import {sourceKey} from './storage';

/**
 * Taking a roadmap upload (M10A §3).
 *
 * The split between what happens here and what happens in the worker is
 * deliberate. **Everything that can refuse the upload happens in the
 * request**, while the teacher is still looking at the screen: the archive is
 * opened, the entry page is chosen, and every file the markup asks for is
 * checked against what arrived. Those are the refusals with an answer — fix
 * the zip, pick a page, include the stylesheet — and finding them out two
 * minutes later in a status column would be useless.
 *
 * The render goes to the worker, because it is the slow part and because the
 * other kind of missing file — one named only inside the page's own script
 * data — cannot be found without running it.
 *
 * The upload is stored once, as it arrived. The worker expands it.
 */

export class RoadmapUploadError extends Error {}

export interface AcceptUploadInput {
  subjectId: string;
  /** Null for the subject's complete-syllabus roadmap. */
  chapterId: string | null;
  fileName: string;
  bytes: Uint8Array;
}

export interface AcceptedUpload {
  assetId: string;
  revision: number;
  /** True when this replaced a roadmap that was already there. */
  replaced: boolean;
}

function parseUpload(fileName: string, bytes: Uint8Array): Bundle {
  const isZip = /\.zip$/i.test(fileName);
  const result = isZip ? readZipBundle(bytes) : singleFileBundle(fileName, bytes);
  if (!result.ok) throw new RoadmapUploadError(refusalMessage(result.refusal));

  const missing = missingReferences(result.bundle);
  if (missing.length > 0) {
    throw new RoadmapUploadError(
      `The page needs a file that is not in the upload: ${missing.join(', ')}`,
    );
  }
  return result.bundle;
}

export async function acceptRoadmapUpload(
  userId: string,
  input: AcceptUploadInput,
): Promise<AcceptedUpload> {
  if (input.bytes.byteLength > MAX_BUNDLE_BYTES) {
    throw new RoadmapUploadError(
      `That file is ${Math.round(input.bytes.byteLength / 1024 / 1024)} MB; the limit is 50 MB.`,
    );
  }

  const bundle = parseUpload(input.fileName, input.bytes);

  const subject = await prisma.subject.findUnique({where: {id: input.subjectId}});
  if (!subject) throw new RoadmapUploadError('That subject no longer exists');

  if (input.chapterId) {
    const chapter = await prisma.chapter.findUnique({where: {id: input.chapterId}});
    if (!chapter || chapter.subjectId !== input.subjectId) {
      throw new RoadmapUploadError('That chapter is not in this subject');
    }
  }

  // findFirst, not findUnique: the complete-syllabus roadmap has a null
  // chapterId, and a compound unique lookup cannot carry a null. (Nor does
  // the compound index constrain those rows — a partial index does; see the
  // 20261211200000_roadmap_print migration.)
  const existing = await prisma.roadmapAsset.findFirst({
    where: {subjectId: input.subjectId, chapterId: input.chapterId},
  });

  // A replacement bumps the revision rather than overwriting in place, so the
  // roadmap students are reading stays whole until the new one is rendered
  // and live. The old revision's files are swept only then (`revisions.ts`).
  const revision = (existing?.revision ?? 0) + 1;
  const extension = /\.zip$/i.test(input.fileName) ? 'zip' : 'html';

  const asset = existing
    ? await prisma.roadmapAsset.update({
        where: {id: existing.id},
        // The live revision's columns are left alone: status is what moves,
        // and a failed render must leave the old poster readable.
        data: {status: 'PROCESSING', failReason: null, uploadedById: userId},
      })
    : await prisma.roadmapAsset.create({
        data: {
          subjectId: input.subjectId,
          chapterId: input.chapterId,
          status: 'PROCESSING',
          revision: 0,
          storagePrefix: '',
          entryFile: bundle.entryFile,
          uploadedById: userId,
        },
      });

  const key = sourceKey(asset.id, revision, extension);
  await putObject(key, input.bytes, extension === 'zip' ? 'application/zip' : 'text/html');

  // Only now does the row point at the upload: a source key written before
  // the object exists is a job that fails on its first read.
  await prisma.roadmapAsset.update({
    where: {id: asset.id},
    data: {sourceKey: key, entryFile: bundle.entryFile},
  });

  await setProgress(asset.id, 5, 'waiting for a free browser');

  try {
    await enqueueRoadmapIngest(asset.id, revision);
  } catch (error: unknown) {
    // Unlike PDF text, this is not survivable: nothing else will ever render
    // it, so the row is told the truth rather than left on PROCESSING.
    const message = error instanceof Error ? error.message : String(error);
    logger.error('roadmap.enqueue_failed', {assetId: asset.id, error: message});
    await prisma.roadmapAsset.update({
      where: {id: asset.id},
      data: {status: 'FAILED', failReason: 'The render could not be queued. Try again.'},
    });
    throw new RoadmapUploadError('The render could not be queued. Try again in a moment.');
  }

  await audit({
    actorId: userId,
    action: AUDIT.roadmapUploaded,
    entity: 'RoadmapAsset',
    entityId: asset.id,
    after: {
      subjectId: input.subjectId,
      chapterId: input.chapterId,
      revision,
      fileName: input.fileName,
      bytes: input.bytes.byteLength,
      files: Object.keys(bundle.files).length,
    },
  });

  return {assetId: asset.id, revision, replaced: Boolean(existing)};
}
