import {createHash} from 'node:crypto';
import {RoadmapKind, RoadmapStatus, type Prisma} from '@prisma/client';
import {AUDIT, audit} from '../audit';
import type {CurrentUser} from '../auth/current-user';
import {logger} from '../logger';
import {prisma} from '../prisma';
import {putObject} from '../s3';
import {enqueueRoadmapIngest} from './queue';
import {sourceHtmlKey, sourcePdfKey} from './storage';

/**
 * The faculty side of roadmaps (M10A §7.4).
 *
 * A stream has a fixed set of slots — one complete-syllabus poster and one
 * per chapter — and the screen is a table of them. That is deliberate: a
 * teacher is not managing a library of documents, they are filling in seven
 * places, and six empty rows say what is missing far better than an empty
 * list does.
 *
 * Nothing here writes topic content (R-3). Uploading stores the files and
 * hands the work to the ingest job; publishing is a separate click.
 */

export interface RoadmapSlot {
  kind: RoadmapKind;
  chapterId: string | null;
  chapterNumber: number | null;
  /** "Complete syllabus" or "Chapter 3 · Advanced JavaScript". */
  title: string;
  boardMarks: number | null;
  document: SlotDocument | null;
}

export interface SlotDocument {
  id: string;
  revision: number;
  status: RoadmapStatus;
  title: string;
  foundCounts: {branches?: number; topics?: number; subNodes?: number} | null;
  declaredCounts: {branches?: number; topics?: number; subNodes?: number} | null;
  warnings: string[];
  nodes: number;
  publishedAt: Date | null;
  createdAt: Date;
}

/**
 * Every slot for a stream, filled or not.
 *
 * The live revision wins; where there is none, the newest attempt is shown
 * so a teacher can see a poster that is still processing or has failed.
 */
export async function roadmapSlots(streamId: string): Promise<RoadmapSlot[]> {
  const [chapters, documents] = await Promise.all([
    prisma.chapter.findMany({
      where: {streamId, version: {status: 'ACTIVE'}},
      orderBy: {number: 'asc'},
      select: {id: true, number: true, name: true, code: true},
    }),
    prisma.roadmapDocument.findMany({
      where: {streamId, status: {not: RoadmapStatus.ARCHIVED}},
      orderBy: [{revision: 'desc'}],
      select: {
        id: true,
        kind: true,
        chapterId: true,
        revision: true,
        status: true,
        title: true,
        foundCounts: true,
        declaredCounts: true,
        extractionLog: true,
        publishedAt: true,
        createdAt: true,
        _count: {select: {nodes: true}},
      },
    }),
  ]);

  const pick = (kind: RoadmapKind, chapterId: string | null) => {
    const matches = documents.filter(
      (document) => document.kind === kind && document.chapterId === chapterId,
    );
    // A published one is what students see, so it is what the row is about.
    return matches.find((document) => document.status === RoadmapStatus.LIVE) ?? matches[0] ?? null;
  };

  const toSlotDocument = (document: (typeof documents)[number] | null): SlotDocument | null => {
    if (!document) return null;
    const log = (document.extractionLog ?? {}) as {warnings?: unknown};
    return {
      id: document.id,
      revision: document.revision,
      status: document.status,
      title: document.title,
      foundCounts: (document.foundCounts ?? null) as SlotDocument['foundCounts'],
      declaredCounts: (document.declaredCounts ?? null) as SlotDocument['declaredCounts'],
      warnings: Array.isArray(log.warnings) ? (log.warnings as string[]) : [],
      nodes: document._count.nodes,
      publishedAt: document.publishedAt,
      createdAt: document.createdAt,
    };
  };

  const slots: RoadmapSlot[] = [
    {
      kind: RoadmapKind.COMPLETE,
      chapterId: null,
      chapterNumber: null,
      title: 'Complete syllabus',
      boardMarks: null,
      document: toSlotDocument(pick(RoadmapKind.COMPLETE, null)),
    },
  ];

  for (const chapter of chapters) {
    slots.push({
      kind: RoadmapKind.CHAPTER,
      chapterId: chapter.id,
      chapterNumber: chapter.number,
      title: `Chapter ${chapter.number} · ${chapter.name}`,
      boardMarks: null,
      document: toSlotDocument(pick(RoadmapKind.CHAPTER, chapter.id)),
    });
  }

  return slots;
}

/**
 * Which slot a dropped file belongs in (§7.4).
 *
 * Matched on the file name, because a teacher dropping fourteen files at
 * once should not have to pair them up by hand. The confirm table shows
 * what was matched before anything is sent, so a wrong guess costs a glance
 * rather than a wrong upload.
 */
export function slotForFileName(
  name: string,
): {kind: RoadmapKind; chapterNumber: number | null} | null {
  const base = name.replace(/\.(pdf|html?)$/i, '');

  const chapter = base.match(/ch(?:apter)?\s*0?([1-9]\d?)/i);
  if (chapter) {
    return {kind: RoadmapKind.CHAPTER, chapterNumber: Number(chapter[1])};
  }

  // Checked after the chapter pattern: "Complete Syllabus" has no number,
  // but a chapter poster's title often contains the word "syllabus" too.
  if (/complete|full[\s-]*syllabus|whole/i.test(base)) {
    return {kind: RoadmapKind.COMPLETE, chapterNumber: null};
  }

  return null;
}

export interface UploadInput {
  streamId: string;
  kind: RoadmapKind;
  chapterId: string | null;
  title: string;
  pdf: Uint8Array;
  /** The design-canvas export the structure is read from (D-75). */
  html: Uint8Array;
}

export type UploadOutcome =
  | {ok: true; documentId: string; revision: number}
  | {ok: false; reason: 'no-html' | 'not-a-pdf' | 'too-big' | 'no-chapter'};

/** 60 MB, as §4 step 1 asks. A poster is three; anything near this is wrong. */
const MAX_PDF_BYTES = 60 * 1024 * 1024;

/**
 * Stores a poster and hands it to the ingest job.
 *
 * The HTML is required, not optional: it is where the structure comes from
 * (D-75), and accepting a PDF alone would create a row that can never become
 * a roadmap. Better to refuse it at the door with a reason.
 */
export async function uploadRoadmap(user: CurrentUser, input: UploadInput): Promise<UploadOutcome> {
  if (input.html.byteLength === 0) return {ok: false, reason: 'no-html'};
  if (input.pdf.byteLength > MAX_PDF_BYTES) return {ok: false, reason: 'too-big'};
  if (input.kind === RoadmapKind.CHAPTER && !input.chapterId) {
    return {ok: false, reason: 'no-chapter'};
  }
  // "%PDF-" — checked rather than trusted from the extension.
  const header = Buffer.from(input.pdf.subarray(0, 5)).toString('latin1');
  if (header !== '%PDF-') return {ok: false, reason: 'not-a-pdf'};

  const previous = await prisma.roadmapDocument.findFirst({
    where: {streamId: input.streamId, kind: input.kind, chapterId: input.chapterId},
    orderBy: {revision: 'desc'},
    select: {revision: true},
  });
  const revision = (previous?.revision ?? 0) + 1;

  const sha = createHash('sha256').update(input.pdf).digest('hex');

  const document = await prisma.roadmapDocument.create({
    data: {
      streamId: input.streamId,
      kind: input.kind,
      chapterId: input.chapterId,
      revision,
      status: RoadmapStatus.PROCESSING,
      title: input.title,
      // Filled in once the keys are known; they contain the document id.
      sourceKey: '',
      sourceSha256: sha,
      htmlKey: '',
      width: 0,
      height: 0,
      imageWidth: 0,
      imageHeight: 0,
      dziPrefix: '',
      creditsBox: {} as never,
      uploadedById: user.id,
    },
    select: {id: true},
  });

  const pdfKey = sourcePdfKey(document.id, sha);
  const htmlKey = sourceHtmlKey(document.id, sha);

  await putObject(pdfKey, input.pdf, 'application/pdf');
  await putObject(htmlKey, input.html, 'text/html');
  await prisma.roadmapDocument.update({
    where: {id: document.id},
    data: {sourceKey: pdfKey, htmlKey},
  });

  await audit({
    actorId: user.id,
    action: AUDIT.roadmapUploaded,
    entity: 'RoadmapDocument',
    entityId: document.id,
    after: {kind: input.kind, chapterId: input.chapterId, revision, title: input.title},
  });

  await enqueueRoadmapIngest(document.id);

  return {ok: true, documentId: document.id, revision};
}

export type PublishOutcome =
  | {ok: true; archived: number; aliases: number}
  | {ok: false; reason: 'not-found' | 'not-reviewable'};

/**
 * Publishes a reviewed poster (§7.4).
 *
 * The previous live revision is archived rather than deleted — its tiles are
 * still on disk under their own revision prefix, and a student with the old
 * page open keeps working until they reload.
 *
 * Keys that moved between the two revisions get an alias row, so a student's
 * progress follows the topic rather than being stranded on a path that no
 * longer exists (R-4).
 */
export async function publishRoadmap(
  user: CurrentUser,
  documentId: string,
): Promise<PublishOutcome> {
  const document = await prisma.roadmapDocument.findUnique({
    where: {id: documentId},
    select: {
      id: true,
      streamId: true,
      kind: true,
      chapterId: true,
      revision: true,
      status: true,
    },
  });
  if (!document) return {ok: false, reason: 'not-found'};
  if (document.status !== RoadmapStatus.NEEDS_REVIEW && document.status !== RoadmapStatus.LIVE) {
    return {ok: false, reason: 'not-reviewable'};
  }

  const superseded = await prisma.roadmapDocument.findMany({
    where: {
      streamId: document.streamId,
      kind: document.kind,
      chapterId: document.chapterId,
      status: RoadmapStatus.LIVE,
      id: {not: document.id},
    },
    select: {id: true},
  });

  const aliases = await buildAliases(
    superseded.map((entry) => entry.id),
    document.id,
    document.streamId,
  );

  await prisma.$transaction(async (tx) => {
    if (superseded.length > 0) {
      await tx.roadmapDocument.updateMany({
        where: {id: {in: superseded.map((entry) => entry.id)}},
        data: {status: RoadmapStatus.ARCHIVED},
      });
    }

    await tx.roadmapDocument.update({
      where: {id: document.id},
      data: {
        status: RoadmapStatus.LIVE,
        publishedById: user.id,
        publishedAt: new Date(),
      },
    });

    for (const alias of aliases) {
      await tx.roadmapKeyAlias.upsert({
        where: {oldKey: alias.oldKey},
        create: alias,
        update: {newKey: alias.newKey},
      });
    }
  });

  await audit({
    actorId: user.id,
    action: AUDIT.roadmapPublished,
    entity: 'RoadmapDocument',
    entityId: document.id,
    after: {revision: document.revision, archived: superseded.length, aliases: aliases.length},
  });

  logger.info('roadmap.published', {
    documentId: document.id,
    revision: document.revision,
    archived: superseded.length,
    aliases: aliases.length,
  });

  return {ok: true, archived: superseded.length, aliases: aliases.length};
}

export async function unpublishRoadmap(
  user: CurrentUser,
  documentId: string,
): Promise<{ok: boolean}> {
  const document = await prisma.roadmapDocument.findUnique({
    where: {id: documentId},
    select: {id: true, status: true},
  });
  if (!document || document.status !== RoadmapStatus.LIVE) return {ok: false};

  await prisma.roadmapDocument.update({
    where: {id: documentId},
    data: {status: RoadmapStatus.NEEDS_REVIEW, publishedAt: null},
  });

  await audit({
    actorId: user.id,
    action: AUDIT.roadmapUnpublished,
    entity: 'RoadmapDocument',
    entityId: documentId,
  });

  return {ok: true};
}

/**
 * Keys that exist in the old revision and not the new one, paired with their
 * closest match in the new one.
 *
 * Exact paths need no alias; what matters is a topic that was renamed or
 * re-parented, where a student's tick would otherwise be stranded. The match
 * is on the last segment within the same parent, which is what a rename
 * looks like.
 */
async function buildAliases(
  oldDocumentIds: readonly string[],
  newDocumentId: string,
  streamId: string,
): Promise<Prisma.RoadmapKeyAliasCreateManyInput[]> {
  if (oldDocumentIds.length === 0) return [];

  const [oldNodes, newNodes] = await Promise.all([
    prisma.roadmapNode.findMany({
      where: {documentId: {in: [...oldDocumentIds]}},
      select: {key: true, label: true},
    }),
    prisma.roadmapNode.findMany({
      where: {documentId: newDocumentId},
      select: {key: true, label: true},
    }),
  ]);

  const newKeys = new Set(newNodes.map((node) => node.key));
  const byParentAndLabel = new Map<string, string>();
  for (const node of newNodes) {
    const parent = node.key.slice(0, node.key.lastIndexOf('/'));
    byParentAndLabel.set(`${parent}::${node.label.toLowerCase()}`, node.key);
  }

  const aliases: Prisma.RoadmapKeyAliasCreateManyInput[] = [];

  for (const node of oldNodes) {
    if (newKeys.has(node.key)) continue;

    const parent = node.key.slice(0, node.key.lastIndexOf('/'));
    const match = byParentAndLabel.get(`${parent}::${node.label.toLowerCase()}`);
    if (match && match !== node.key) {
      aliases.push({oldKey: node.key, newKey: match, streamId});
    }
  }

  return aliases;
}
