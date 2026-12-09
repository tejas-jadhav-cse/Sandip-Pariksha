import type {Job} from 'bullmq';
import {AUDIT, audit} from '../../lib/audit';
import {extractPdfText} from '../../lib/content/extract-text';
import type {PdfTextJob} from '../../lib/content/queue';
import {logger} from '../../lib/logger';
import {prisma} from '../../lib/prisma';
import {getObject} from '../../lib/s3';

/**
 * Fills `ContentItem.extractedText` for an uploaded PDF (spec §13.4).
 *
 * The row may already be gone — a teacher can upload a file and delete the
 * archived version it replaced within the same minute — so a missing item is a
 * finished job, not a failure to retry.
 */
export async function processPdfText(job: Job<PdfTextJob>): Promise<void> {
  const {contentItemId} = job.data;

  const item = await prisma.contentItem.findUnique({where: {id: contentItemId}});
  if (!item) {
    logger.info('pdf_text.item_gone', {contentItemId});
    return;
  }
  if (item.mime !== 'application/pdf') return;

  const bytes = await getObject(item.fileKey);
  const extracted = await extractPdfText(bytes);

  await prisma.contentItem.update({
    where: {id: contentItemId},
    data: {extractedText: extracted.text || null},
  });

  logger.info('pdf_text.extracted', {
    contentItemId,
    pages: extracted.pages,
    characters: extracted.text.length,
    looksScanned: extracted.looksScanned,
  });

  await audit({
    actorId: item.uploadedById,
    action: AUDIT.contentTextExtracted,
    entity: 'ContentItem',
    entityId: contentItemId,
    after: {
      pages: extracted.pages,
      characters: extracted.text.length,
      looksScanned: extracted.looksScanned,
    },
  });
}
