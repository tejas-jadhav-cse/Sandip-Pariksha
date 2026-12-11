import type {Job} from 'bullmq';
import {ingestRoadmap} from '../../lib/roadmaps/ingest';
import type {RoadmapIngestJob} from '../../lib/roadmaps/queue';
import {logger} from '../../lib/logger';
import {prisma} from '../../lib/prisma';

/**
 * Renders an uploaded poster and reads its structure (M10A §4).
 *
 * The document may already be gone — a teacher can upload a poster and
 * replace it within the same minute — so a missing row is a finished job,
 * not a failure to retry.
 *
 * `ingestRoadmap` marks the document FAILED with a readable reason before it
 * rethrows, so a job that exhausts its attempts still leaves something the
 * review screen can show.
 */
export async function processRoadmapIngest(job: Job<RoadmapIngestJob>): Promise<void> {
  const {documentId} = job.data;

  const exists = await prisma.roadmapDocument.findUnique({
    where: {id: documentId},
    select: {id: true},
  });
  if (!exists) {
    logger.info('roadmap.document_gone', {documentId});
    return;
  }

  const result = await ingestRoadmap(documentId);

  logger.info('roadmap.ingest_done', {
    documentId,
    nodes: result.nodes,
    callouts: result.callouts,
    tiles: result.tiles,
    orphans: result.orphans,
    tookMs: result.tookMs,
  });
}
