import {type ContentItem, type ContentSlot, PubStatus, VersionStatus} from '@prisma/client';
import {unzipSync} from 'fflate';
import {AUDIT, audit} from '../audit';
import {prisma} from '../prisma';
import {subjectForCourse} from '../structure/subject';
import {deleteObject, putObject} from '../s3';
import type {ContentStatus} from '../../components/content/types';
import {enqueuePdfText} from './queue';
import {
  CHAPTER_SLOTS,
  CONCEPT_SLOTS,
  MAX_CONTENT_BYTES,
  extensionOf,
  isIgnorableZipEntry,
  mimeForFile,
  ownerOfSlot,
  parseContentFileName,
} from './slots';

/**
 * Syllabus content: the notes, mind maps and explanations faculty upload into
 * the slots of a chapter or a concept (spec §12.3, §13.4).
 *
 * Content is made outside the platform and uploaded as PDFs and images
 * (spec §1), so this file is mostly about three things: knowing which slots
 * are still empty, storing a file privately, and replacing one without losing
 * what was there before.
 *
 * Files are stored PRIVATE in object storage and never linked to directly.
 * Everything a browser loads comes through `/api/content/[id]`, which checks
 * the session and the student's stream on every request (D-33).
 */

// ---------------------------------------------------------------------------
// The tree with slot status
// ---------------------------------------------------------------------------

export interface SlotItemView {
  id: string;
  title: string;
  mime: string;
  sizeBytes: number;
  status: ContentStatus;
  version: number;
  allowDownload: boolean;
  hasExtractedText: boolean;
  updatedAt: string;
}

export interface SlotView {
  slot: ContentSlot;
  item: SlotItemView | null;
}

export interface ConceptNode {
  id: string;
  code: string;
  number: string;
  name: string;
  summary: string | null;
  slots: SlotView[];
}

export interface TopicNode {
  id: string;
  number: string;
  name: string;
  concepts: ConceptNode[];
}

export interface ChapterNode {
  id: string;
  code: string;
  number: number;
  name: string;
  slots: SlotView[];
  topics: TopicNode[];
  /** Slots with a non-archived item, out of every slot in the chapter. */
  filled: number;
  total: number;
  published: number;
}

export interface ContentTree {
  /** Which subject's chapters these are (M10A §2.1). */
  subjectId: string;
  subjectName: string;
  versionId: string;
  versionLabel: string;
  streamId: string;
  streamCode: string;
  streamName: string;
  chapters: ChapterNode[];
}

function viewOf(item: ContentItem | undefined): SlotItemView | null {
  if (!item) return null;
  return {
    id: item.id,
    title: item.title,
    mime: item.mime,
    sizeBytes: item.sizeBytes,
    // RESERVED is a question held back for a live exam (D-62) and is never
    // set on a content item; narrowing here keeps it out of the content UI's
    // own union rather than widening that to a state it cannot be in.
    status: item.status === PubStatus.RESERVED ? 'DRAFT' : item.status,
    version: item.version,
    allowDownload: item.allowDownload,
    hasExtractedText: Boolean(item.extractedText),
    updatedAt: item.updatedAt.toISOString(),
  };
}

/**
 * The live item in a slot.
 *
 * A slot holds a history, not a single row: replacing a file archives the old
 * one and adds a new one a version up (spec §12.3 "replace keeps a version").
 * The newest non-archived row is the one that counts.
 */
function liveIn(items: ContentItem[], slot: ContentSlot): ContentItem | undefined {
  return items
    .filter((item) => item.slot === slot && item.status !== PubStatus.ARCHIVED)
    .sort((a, b) => b.version - a.version)[0];
}

/** The active syllabus version for a standard, or the newest draft if none. */
export async function activeVersionFor(standardNumber: number): Promise<string | null> {
  const active = await prisma.syllabusVersion.findFirst({
    where: {standard: {number: standardNumber}, status: VersionStatus.ACTIVE},
  });
  return active?.id ?? null;
}

export async function contentTree(
  streamId: string,
  versionId?: string,
): Promise<ContentTree | null> {
  const stream = await prisma.stream.findUnique({
    where: {id: streamId},
    include: {standard: true},
  });
  if (!stream) return null;

  const version = versionId
    ? await prisma.syllabusVersion.findUnique({where: {id: versionId}})
    : await prisma.syllabusVersion.findFirst({
        where: {standardId: stream.standardId, status: VersionStatus.ACTIVE},
      });
  if (!version) return null;

  // A course can hold more than one subject; the tree is one subject's.
  const subject = await subjectForCourse(streamId);
  if (!subject) return null;

  const chapters = await prisma.chapter.findMany({
    where: {versionId: version.id, subjectId: subject.id},
    orderBy: {number: 'asc'},
    include: {
      topics: {
        orderBy: {number: 'asc'},
        include: {concepts: {orderBy: {number: 'asc'}}},
      },
    },
  });

  const chapterIds = chapters.map((chapter) => chapter.id);
  const conceptIds = chapters.flatMap((chapter) =>
    chapter.topics.flatMap((topic) => topic.concepts.map((concept) => concept.id)),
  );

  const items = await prisma.contentItem.findMany({
    where: {
      OR: [{chapterId: {in: chapterIds}}, {conceptId: {in: conceptIds}}],
    },
  });
  const byChapter = groupBy(items, (item) => item.chapterId);
  const byConcept = groupBy(items, (item) => item.conceptId);

  const nodes: ChapterNode[] = chapters.map((chapter) => {
    const chapterItems = byChapter.get(chapter.id) ?? [];
    const slots: SlotView[] = CHAPTER_SLOTS.map((slot) => ({
      slot,
      item: viewOf(liveIn(chapterItems, slot)),
    }));

    const topics: TopicNode[] = chapter.topics.map((topic) => ({
      id: topic.id,
      number: topic.number,
      name: topic.name,
      concepts: topic.concepts.map((concept) => {
        const conceptItems = byConcept.get(concept.id) ?? [];
        return {
          id: concept.id,
          code: concept.code,
          number: concept.number,
          name: concept.name,
          summary: concept.summary,
          slots: CONCEPT_SLOTS.map((slot) => ({
            slot,
            item: viewOf(liveIn(conceptItems, slot)),
          })),
        };
      }),
    }));

    const every = [...slots, ...topics.flatMap((topic) => topic.concepts.flatMap((c) => c.slots))];
    return {
      id: chapter.id,
      code: chapter.code,
      number: chapter.number,
      name: chapter.name,
      slots,
      topics,
      filled: every.filter((slot) => slot.item !== null).length,
      published: every.filter((slot) => slot.item?.status === PubStatus.PUBLISHED).length,
      total: every.length,
    };
  });

  return {
    versionId: version.id,
    versionLabel: version.label,
    streamId: stream.id,
    streamCode: stream.code,
    streamName: stream.name,
    subjectId: subject.id,
    subjectName: subject.name,
    chapters: nodes,
  };
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

export interface UploadTarget {
  slot: ContentSlot;
  chapterId?: string | null;
  conceptId?: string | null;
}

export interface UploadResult {
  id: string;
  /** True when the slot already held a file, which is now version n-1. */
  replaced: boolean;
  version: number;
}

export class ContentUploadError extends Error {}

/**
 * Stores a file in a slot.
 *
 * If the slot already holds something, the old row is archived and the new one
 * comes in a version up, **inheriting its status and download setting**. That
 * last part matters: a teacher swapping a corrected PDF into a published slot
 * mid-term should not silently take the notes away from a class, and should
 * not have to remember to re-publish.
 */
export async function uploadToSlot(
  actorId: string,
  target: UploadTarget,
  file: {name: string; data: Uint8Array; title?: string},
): Promise<UploadResult> {
  const owner = ownerOfSlot(target.slot);
  const chapterId = owner === 'chapter' ? (target.chapterId ?? null) : null;
  const conceptId = owner === 'concept' ? (target.conceptId ?? null) : null;

  if (owner === 'chapter' && !chapterId) {
    throw new ContentUploadError('That slot belongs to a chapter, but no chapter was given');
  }
  if (owner === 'concept' && !conceptId) {
    throw new ContentUploadError('That slot belongs to a concept, but no concept was given');
  }

  const mime = mimeForFile(file.name);
  if (!mime) {
    throw new ContentUploadError(`${file.name} is not a PDF, PNG or JPG`);
  }
  if (file.data.byteLength > MAX_CONTENT_BYTES) {
    throw new ContentUploadError(`${file.name} is larger than 25 MB`);
  }
  if (file.data.byteLength === 0) {
    throw new ContentUploadError(`${file.name} is empty`);
  }

  const existing = await prisma.contentItem.findMany({
    where: {
      slot: target.slot,
      ...(chapterId ? {chapterId} : {conceptId}),
    },
  });
  // Replacing inherits the slot's published and download settings (D-38).
  const live = liveIn(existing, target.slot);
  const highest = existing.reduce((top, item) => Math.max(top, item.version), 0);

  const item = await prisma.contentItem.create({
    data: {
      slot: target.slot,
      chapterId,
      conceptId,
      title: file.title?.trim() || defaultTitle(file.name),
      fileKey: 'pending',
      mime,
      sizeBytes: file.data.byteLength,
      allowDownload: live?.allowDownload ?? false,
      status: live?.status ?? PubStatus.DRAFT,
      version: highest + 1,
      uploadedById: actorId,
    },
  });

  // Keyed by row id, so re-uploading the same file name never collides and a
  // stray object can always be traced back to the row that made it.
  const fileKey = `content/${item.id}${extensionOf(file.name)}`;
  await putObject(fileKey, file.data, mime);
  await prisma.contentItem.update({where: {id: item.id}, data: {fileKey}});

  if (live) {
    await prisma.contentItem.update({
      where: {id: live.id},
      data: {status: PubStatus.ARCHIVED},
    });
  }

  await audit({
    actorId,
    action: live ? AUDIT.contentReplaced : AUDIT.contentUploaded,
    entity: 'ContentItem',
    entityId: item.id,
    before: live ? {version: live.version, title: live.title} : undefined,
    after: {slot: target.slot, chapterId, conceptId, version: item.version, mime},
  });

  if (mime === 'application/pdf') await enqueuePdfText(item.id);

  return {id: item.id, replaced: Boolean(live), version: item.version};
}

function defaultTitle(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return base.slice(0, base.length - extensionOf(base).length) || base;
}

// ---------------------------------------------------------------------------
// Publish, archive, download
// ---------------------------------------------------------------------------

export async function setContentStatus(
  actorId: string,
  id: string,
  status: PubStatus,
): Promise<void> {
  const before = await prisma.contentItem.findUnique({where: {id}});
  if (!before) throw new ContentUploadError('That file is no longer there');
  if (before.status === status) return;

  await prisma.contentItem.update({where: {id}, data: {status}});
  await audit({
    actorId,
    action: status === PubStatus.PUBLISHED ? AUDIT.contentPublished : AUDIT.contentArchived,
    entity: 'ContentItem',
    entityId: id,
    before: {status: before.status},
    after: {status},
  });
}

export async function setAllowDownload(
  actorId: string,
  id: string,
  allowDownload: boolean,
): Promise<void> {
  const before = await prisma.contentItem.findUnique({where: {id}});
  if (!before) throw new ContentUploadError('That file is no longer there');
  if (before.allowDownload === allowDownload) return;

  await prisma.contentItem.update({where: {id}, data: {allowDownload}});
  await audit({
    actorId,
    action: AUDIT.contentDownloadChanged,
    entity: 'ContentItem',
    entityId: id,
    before: {allowDownload: before.allowDownload},
    after: {allowDownload},
  });
}

/**
 * Removes an archived version for good — the object as well as the row.
 *
 * Only archived rows, and only one at a time: the live file in a slot is what
 * a class is reading from, and nothing in this screen should be able to take
 * it away by accident.
 */
export async function deleteArchived(actorId: string, id: string): Promise<void> {
  const item = await prisma.contentItem.findUnique({where: {id}});
  if (!item) return;
  if (item.status !== PubStatus.ARCHIVED) {
    throw new ContentUploadError('Archive the file before deleting it');
  }

  await prisma.contentItem.delete({where: {id}});
  await deleteObject(item.fileKey);
  await audit({
    actorId,
    action: AUDIT.contentArchived,
    entity: 'ContentItem',
    entityId: id,
    before: {title: item.title, version: item.version, deleted: false},
    after: {deleted: true},
  });
}

/** Every version ever uploaded into one slot, newest first. */
export async function slotHistory(
  slot: ContentSlot,
  owner: {chapterId?: string; conceptId?: string},
): Promise<SlotItemView[]> {
  const items = await prisma.contentItem.findMany({
    where: {
      slot,
      ...(owner.chapterId ? {chapterId: owner.chapterId} : {conceptId: owner.conceptId}),
    },
    orderBy: {version: 'desc'},
  });
  return items.map((item) => viewOf(item)).filter((item): item is SlotItemView => item !== null);
}

// ---------------------------------------------------------------------------
// Bulk ZIP (spec §13.4)
// ---------------------------------------------------------------------------

export interface BulkEntryResult {
  fileName: string;
  outcome: 'uploaded' | 'replaced' | 'skipped';
  /** Why it was skipped, in words a teacher can act on. */
  reason?: string;
  code?: string;
  slot?: ContentSlot;
}

export interface BulkReport {
  uploaded: number;
  replaced: number;
  skipped: number;
  entries: BulkEntryResult[];
}

const NAME_PROBLEMS: Record<string, string> = {
  'not-accepted-type': 'Only PDF, PNG and JPG files are accepted',
  'no-separator': 'Name it <code>_<slot>.pdf, for example SCI-3_chapter-notes.pdf',
  'unknown-slot': 'The part after the underscore is not a slot name',
  'slot-wrong-level': 'That slot belongs to the other level: chapter slots need a chapter code',
};

/**
 * Unpacks a ZIP of named files into their slots (spec §13.4).
 *
 * Every entry is reported, including the ones that were skipped and why.
 * A teacher uploading 60 files needs to know which four did not land, not a
 * count — and a silent skip is how a chapter ends up missing its notes in
 * February.
 */
export async function bulkUpload(
  actorId: string,
  versionId: string,
  zip: Uint8Array,
): Promise<BulkReport> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip);
  } catch {
    throw new ContentUploadError('That file could not be opened as a ZIP');
  }

  const [chapters, concepts] = await Promise.all([
    prisma.chapter.findMany({where: {versionId}, select: {id: true, code: true}}),
    prisma.concept.findMany({where: {versionId}, select: {id: true, code: true}}),
  ]);
  const chapterIdByCode = new Map(chapters.map((chapter) => [chapter.code, chapter.id]));
  const conceptIdByCode = new Map(concepts.map((concept) => [concept.code, concept.id]));

  const report: BulkReport = {uploaded: 0, replaced: 0, skipped: 0, entries: []};

  for (const [path, data] of Object.entries(entries)) {
    if (isIgnorableZipEntry(path)) continue;
    const fileName = path.split(/[\\/]/).pop() ?? path;

    const parsed = parseContentFileName(fileName);
    if (!parsed.ok) {
      report.skipped += 1;
      report.entries.push({
        fileName,
        outcome: 'skipped',
        reason: NAME_PROBLEMS[parsed.problem] ?? 'That name could not be read',
      });
      continue;
    }

    const {code, slot, owner} = parsed.value;
    const ownerId = owner === 'chapter' ? chapterIdByCode.get(code) : conceptIdByCode.get(code);
    if (!ownerId) {
      report.skipped += 1;
      report.entries.push({
        fileName,
        outcome: 'skipped',
        code,
        slot,
        reason: `There is no ${owner} with the code ${code} in this syllabus version`,
      });
      continue;
    }

    try {
      const result = await uploadToSlot(
        actorId,
        owner === 'chapter' ? {slot, chapterId: ownerId} : {slot, conceptId: ownerId},
        {name: fileName, data},
      );
      if (result.replaced) report.replaced += 1;
      else report.uploaded += 1;
      report.entries.push({
        fileName,
        outcome: result.replaced ? 'replaced' : 'uploaded',
        code,
        slot,
      });
    } catch (error) {
      report.skipped += 1;
      report.entries.push({
        fileName,
        outcome: 'skipped',
        code,
        slot,
        reason: error instanceof Error ? error.message : 'That file could not be stored',
      });
    }
  }

  return report;
}

// ---------------------------------------------------------------------------
// Coverage
// ---------------------------------------------------------------------------

export interface CoverageRow {
  chapterCode: string;
  chapterName: string;
  number: number;
  filled: number;
  published: number;
  total: number;
  /** Published slots as a whole-number percentage. */
  percent: number;
}

export function coverageOf(tree: ContentTree): CoverageRow[] {
  return tree.chapters.map((chapter) => ({
    chapterCode: chapter.code,
    chapterName: chapter.name,
    number: chapter.number,
    filled: chapter.filled,
    published: chapter.published,
    total: chapter.total,
    percent: chapter.total === 0 ? 0 : Math.round((chapter.published / chapter.total) * 100),
  }));
}

function groupBy<T>(items: T[], key: (item: T) => string | null): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    if (!id) continue;
    const list = map.get(id);
    if (list) list.push(item);
    else map.set(id, [item]);
  }
  return map;
}
