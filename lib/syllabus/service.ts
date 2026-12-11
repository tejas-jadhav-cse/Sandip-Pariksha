import {type Prisma, PubStatus, VersionStatus} from '@prisma/client';
import {AUDIT, audit} from '../audit';
import {type Blueprint, validateBlueprint} from '../engine/blueprint';
import {
  type SyllabusPreview,
  type SyllabusStream,
  buildSyllabusPreview,
} from '../importers/syllabus';
import {readTable} from '../importers/table';
import {prisma} from '../prisma';
import {getObject, putObject} from '../s3';
import {subjectForCourse} from '../structure/subject';

/**
 * Syllabus versions, the import that fills one, and the blueprints that hang
 * off it (spec §12.4, §13.1) — super admin only.
 *
 * The rule that shapes all of this: **a syllabus version is never edited in
 * place.** An import creates a DRAFT; activating it retires the one before.
 * Papers, questions and results all point at a version, so a past mock still
 * knows the syllabus it was written against (D-15), and the 2027-28 NEP
 * syllabus for Std 11 lands as a new version rather than a rewrite.
 */

const IMPORT_KIND = 'syllabus';

/** The sheet the generated template puts the rows on; see the students one. */
const SHEET_NAME = 'Syllabus';

// ---------------------------------------------------------------------------
// Standards and versions
// ---------------------------------------------------------------------------

export interface StreamCard {
  streamId: string;
  streamCode: string;
  streamName: string;
  boardSubjectCode: string | null;
  standardNumber: number;
  /** Shared with any sibling stream: the switch is on the standard. */
  standardIsLive: boolean;
  /** Other streams the same switch controls, for the card's supporting line. */
  siblingNames: string[];
  activeVersionLabel: string | null;
  chapters: number;
  concepts: number;
  approvedQuestions: number;
}

export async function listStreamCards(): Promise<StreamCard[]> {
  const streams = await prisma.stream.findMany({
    include: {standard: true},
    orderBy: [{standard: {number: 'asc'}}, {code: 'asc'}],
  });

  const activeVersions = await prisma.syllabusVersion.findMany({
    where: {status: VersionStatus.ACTIVE},
  });
  const activeByStandard = new Map(activeVersions.map((version) => [version.standardId, version]));

  const cards: StreamCard[] = [];
  for (const stream of streams) {
    const active = activeByStandard.get(stream.standardId) ?? null;

    // Counted per subject, so a second subject's chapters are not added in.
    const subject = await subjectForCourse(stream.id);

    const [chapters, concepts, approvedQuestions] =
      active && subject
        ? await Promise.all([
            prisma.chapter.count({where: {versionId: active.id, subjectId: subject.id}}),
            prisma.concept.count({
              where: {versionId: active.id, topic: {chapter: {subjectId: subject.id}}},
            }),
            prisma.question.count({
              where: {
                status: PubStatus.PUBLISHED,
                concept: {versionId: active.id, topic: {chapter: {subjectId: subject.id}}},
              },
            }),
          ])
        : [0, 0, 0];

    cards.push({
      streamId: stream.id,
      streamCode: stream.code,
      streamName: stream.name,
      boardSubjectCode: stream.boardSubjectCode,
      standardNumber: stream.standard.number,
      standardIsLive: stream.standard.isLive,
      siblingNames: streams
        .filter((other) => other.standardId === stream.standardId && other.id !== stream.id)
        .map((other) => other.name),
      activeVersionLabel: active?.label ?? null,
      chapters,
      concepts,
      approvedQuestions,
    });
  }

  return cards;
}

export interface VersionRow {
  id: string;
  label: string;
  standardNumber: number;
  status: VersionStatus;
  chapters: number;
  topics: number;
  concepts: number;
}

export async function listVersions(): Promise<VersionRow[]> {
  const versions = await prisma.syllabusVersion.findMany({
    include: {
      standard: true,
      _count: {select: {chapters: true, topics: true, concepts: true}},
    },
    orderBy: [{standard: {number: 'asc'}}, {label: 'desc'}],
  });

  return versions.map((version) => ({
    id: version.id,
    label: version.label,
    standardNumber: version.standard.number,
    status: version.status,
    chapters: version._count.chapters,
    topics: version._count.topics,
    concepts: version._count.concepts,
  }));
}

/**
 * Turns a standard's visibility on or off (spec §6, §2.5).
 *
 * This is the "Coming soon" switch. It is on the standard rather than the
 * stream because Std 11 has one common syllabus and Std 12 has two that are
 * launched together; a half-live standard would mean a Science student seeing
 * the syllabus while a Commerce student in the same room did not.
 */
export async function setStandardLive(
  actorId: string,
  standardNumber: number,
  isLive: boolean,
): Promise<void> {
  const before = await prisma.standard.findUnique({where: {number: standardNumber}});
  if (!before) throw new Error(`Standard ${standardNumber} does not exist`);
  if (before.isLive === isLive) return;

  await prisma.standard.update({where: {number: standardNumber}, data: {isLive}});
  await audit({
    actorId,
    action: AUDIT.standardVisibilityChanged,
    entity: 'Standard',
    entityId: before.id,
    before: {isLive: before.isLive},
    after: {isLive},
  });
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export interface SyllabusJobView {
  id: string;
  fileName: string;
  preview: SyllabusPreview;
  /** Labels already used for the standard this file carries. */
  takenLabels: string[];
}

interface SyllabusJobSummary extends Prisma.JsonObject {
  fileName: string;
  totalRows: number;
  standard: number | null;
  chapters: number;
  topics: number;
  concepts: number;
  errors: number;
}

async function syllabusContext(): Promise<{streamCodes: string[]}> {
  const streams = await prisma.stream.findMany({select: {code: true}});
  return {streamCodes: streams.map((stream) => stream.code)};
}

async function takenLabelsFor(standard: number | null): Promise<string[]> {
  if (standard === null) return [];
  const versions = await prisma.syllabusVersion.findMany({
    where: {standard: {number: standard}},
    select: {label: true},
  });
  return versions.map((version) => version.label);
}

export async function createSyllabusImport(
  actorId: string,
  fileName: string,
  data: Uint8Array,
): Promise<SyllabusJobView> {
  const table = await readTable(data, fileName, {sheet: SHEET_NAME});
  const preview = buildSyllabusPreview(table, await syllabusContext());

  const extension = fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx';
  const job = await prisma.importJob.create({
    data: {
      kind: IMPORT_KIND,
      fileKey: 'pending',
      status: 'PREVIEW',
      createdById: actorId,
      summary: summaryOf(fileName, preview),
      errors: preview.errors as unknown as Prisma.InputJsonValue,
    },
  });

  const fileKey = `imports/syllabus/${job.id}.${extension}`;
  await putObject(fileKey, data, contentTypeFor(extension));
  await prisma.importJob.update({where: {id: job.id}, data: {fileKey}});

  await audit({
    actorId,
    action: AUDIT.syllabusPreviewed,
    entity: 'ImportJob',
    entityId: job.id,
    after: {fileName, ...preview.counts, errors: preview.errors.length},
  });

  return {
    id: job.id,
    fileName,
    preview,
    takenLabels: await takenLabelsFor(preview.standard),
  };
}

/**
 * Re-reads the stored file and validates it again.
 *
 * Same rule as the student import (D-31): the browser says which job, and
 * nothing else. A posted tree would let anyone who can reach the form write a
 * syllabus of their choosing.
 */
export async function readSyllabusImport(id: string): Promise<SyllabusJobView | null> {
  const job = await prisma.importJob.findUnique({where: {id}});
  if (!job || job.kind !== IMPORT_KIND) return null;

  const summary = (job.summary ?? {}) as {fileName?: string};
  const fileName = summary.fileName ?? 'syllabus';

  const data = await getObject(job.fileKey);
  const table = await readTable(data, fileName, {sheet: SHEET_NAME});
  const preview = buildSyllabusPreview(table, await syllabusContext());

  return {
    id: job.id,
    fileName,
    preview,
    takenLabels: await takenLabelsFor(preview.standard),
  };
}

export interface SyllabusImportResult {
  versionId: string;
  label: string;
  standardNumber: number;
  chapters: number;
  topics: number;
  concepts: number;
}

/**
 * Writes the tree into a new DRAFT version.
 *
 * Rows with problems are left out; the review screen has already shown them,
 * and a half-chapter is better than no import when a 400-row file has three
 * typos in it. Nothing a student can see changes until the version is
 * activated.
 */
export async function commitSyllabusImport(
  actorId: string,
  id: string,
  options: {label: string},
): Promise<SyllabusImportResult> {
  const job = await readSyllabusImport(id);
  if (!job) throw new Error('That import is no longer available');

  const {preview} = job;
  const label = options.label.trim();
  if (label === '') throw new Error('Give the version a label, such as 2027-28');
  if (preview.standard === null) throw new Error('The file does not say which standard it is for');
  if (preview.counts.concepts === 0) throw new Error('The file has no usable rows');

  const standard = await prisma.standard.findUnique({where: {number: preview.standard}});
  if (!standard) throw new Error(`Standard ${preview.standard} does not exist`);

  const clash = await prisma.syllabusVersion.findUnique({
    where: {standardId_label: {standardId: standard.id, label}},
  });
  if (clash)
    throw new Error(`Standard ${preview.standard} already has a version called “${label}”`);

  const streams = await prisma.stream.findMany({select: {id: true, code: true}});
  const streamIdByCode = new Map(streams.map((stream) => [stream.code, stream.id]));

  const result = await prisma.$transaction(async (tx) => {
    const version = await tx.syllabusVersion.create({
      data: {label, standardId: standard.id, status: VersionStatus.DRAFT},
    });

    let chapters = 0;
    let topics = 0;
    let concepts = 0;

    for (const stream of preview.streams) {
      const streamId = streamIdByCode.get(stream.streamCode);
      if (!streamId) continue;

      // Chapters hang off a subject now (M10A §2.1). An imported syllabus is
      // this course's main subject — today always Information Technology.
      const subject = await tx.subject.findFirst({
        where: {courseId: streamId, archived: false},
        orderBy: [{order: 'asc'}, {createdAt: 'asc'}],
        select: {id: true},
      });
      if (!subject) continue;

      for (const chapter of stream.chapters) {
        const createdChapter = await tx.chapter.create({
          data: {
            versionId: version.id,
            streamId,
            subjectId: subject.id,
            number: chapter.number,
            code: chapter.code,
            name: chapter.name,
          },
        });
        chapters += 1;

        for (const topic of chapter.topics) {
          const createdTopic = await tx.topic.create({
            data: {
              versionId: version.id,
              chapterId: createdChapter.id,
              number: topic.number,
              name: topic.name,
            },
          });
          topics += 1;

          if (topic.concepts.length === 0) continue;
          await tx.concept.createMany({
            data: topic.concepts.map((concept) => ({
              versionId: version.id,
              topicId: createdTopic.id,
              number: concept.number,
              code: concept.code,
              name: concept.name,
              summary: concept.summary,
            })),
          });
          concepts += topic.concepts.length;
        }
      }
    }

    return {versionId: version.id, chapters, topics, concepts};
  });

  await prisma.importJob.update({
    where: {id},
    data: {
      status: 'DONE',
      summary: {
        ...summaryOf(job.fileName, preview),
        versionId: result.versionId,
        label,
      },
    },
  });

  await audit({
    actorId,
    action: AUDIT.syllabusImported,
    entity: 'SyllabusVersion',
    entityId: result.versionId,
    after: {label, standard: preview.standard, ...result},
  });

  return {
    versionId: result.versionId,
    label,
    standardNumber: preview.standard,
    chapters: result.chapters,
    topics: result.topics,
    concepts: result.concepts,
  };
}

/**
 * Makes a draft version the live one, and retires the version it replaces.
 *
 * One ACTIVE version per standard, enforced here rather than by a constraint,
 * because the swap has to be atomic: a moment with two active versions would
 * let a paper generate against the wrong syllabus.
 */
export async function activateVersion(actorId: string, versionId: string): Promise<void> {
  const version = await prisma.syllabusVersion.findUnique({
    where: {id: versionId},
    include: {standard: true, _count: {select: {chapters: true, concepts: true}}},
  });
  if (!version) throw new Error('That version does not exist');
  if (version.status === VersionStatus.ACTIVE) return;
  if (version.status === VersionStatus.RETIRED) {
    throw new Error('A retired version cannot be made active again');
  }
  if (version._count.chapters === 0) {
    throw new Error('That version has no chapters yet');
  }

  const retired = await prisma.$transaction(async (tx) => {
    const previous = await tx.syllabusVersion.findFirst({
      where: {standardId: version.standardId, status: VersionStatus.ACTIVE},
    });
    if (previous) {
      await tx.syllabusVersion.update({
        where: {id: previous.id},
        data: {status: VersionStatus.RETIRED},
      });
    }
    await tx.syllabusVersion.update({
      where: {id: versionId},
      data: {status: VersionStatus.ACTIVE},
    });
    return previous;
  });

  await audit({
    actorId,
    action: AUDIT.syllabusActivated,
    entity: 'SyllabusVersion',
    entityId: versionId,
    before: retired ? {retired: retired.label} : undefined,
    after: {label: version.label, standard: version.standard.number},
  });
}

// ---------------------------------------------------------------------------
// Blueprints
// ---------------------------------------------------------------------------

export interface BlueprintView {
  streamId: string;
  streamCode: string;
  streamName: string;
  versionId: string;
  versionLabel: string;
  /** Chapters of this stream in the version, in syllabus order. */
  chapters: {code: string; number: number; name: string}[];
  blueprint: Blueprint;
  updatedAt: string | null;
}

export async function listBlueprints(): Promise<BlueprintView[]> {
  const versions = await prisma.syllabusVersion.findMany({
    where: {status: VersionStatus.ACTIVE},
    select: {
      id: true,
      label: true,
      blueprints: {include: {subject: {include: {course: true}}}},
    },
  });

  const views: BlueprintView[] = [];
  for (const version of versions) {
    for (const row of version.blueprints) {
      const course = row.subject.course;
      const chapters = await prisma.chapter.findMany({
        where: {versionId: version.id, subjectId: row.subjectId},
        orderBy: {number: 'asc'},
        select: {code: true, number: true, name: true},
      });
      views.push({
        streamId: course.id,
        streamCode: course.code,
        streamName: course.name,
        versionId: version.id,
        versionLabel: version.label,
        chapters,
        blueprint: row.data as unknown as Blueprint,
        updatedAt: row.updatedAt.toISOString(),
      });
    }
  }

  return views.sort((a, b) => a.streamCode.localeCompare(b.streamCode));
}

/**
 * Saves a matrix, refusing one that does not add up.
 *
 * The editor validates as you type, but that is a courtesy: this is the check
 * that counts, because a server action is its own entry point (spec §16). A
 * blueprint that does not total 80 would produce short papers for a whole
 * cohort before anyone noticed.
 */
export async function saveBlueprint(
  actorId: string,
  streamId: string,
  versionId: string,
  blueprint: Blueprint,
): Promise<void> {
  const report = validateBlueprint(blueprint);
  if (!report.ok) {
    throw new Error(report.issues[0]?.message ?? 'That blueprint does not add up');
  }

  // The blueprint belongs to the course's subject (M10A §2.1); the editor
  // still works in courses, so the subject is resolved here.
  const subject = await prisma.subject.findFirst({
    where: {courseId: streamId, archived: false},
    orderBy: [{order: 'asc'}, {createdAt: 'asc'}],
    select: {id: true},
  });
  if (!subject) throw new Error('That course has no subject to hold a blueprint');

  const before = await prisma.blueprint.findUnique({
    where: {subjectId_versionId: {subjectId: subject.id, versionId}},
  });

  await prisma.blueprint.upsert({
    where: {subjectId_versionId: {subjectId: subject.id, versionId}},
    create: {
      subjectId: subject.id,
      versionId,
      data: blueprint as unknown as Prisma.InputJsonValue,
    },
    update: {data: blueprint as unknown as Prisma.InputJsonValue},
  });

  await audit({
    actorId,
    action: AUDIT.blueprintSaved,
    entity: 'Blueprint',
    entityId: before?.id ?? `${streamId}:${versionId}`,
    before: before ? (before.data as Prisma.InputJsonValue) : undefined,
    after: blueprint as unknown as Prisma.InputJsonValue,
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function summaryOf(fileName: string, preview: SyllabusPreview): SyllabusJobSummary {
  return {
    fileName,
    totalRows: preview.totalRows,
    standard: preview.standard,
    chapters: preview.counts.chapters,
    topics: preview.counts.topics,
    concepts: preview.counts.concepts,
    errors: preview.errors.length,
  };
}

function contentTypeFor(extension: 'csv' | 'xlsx'): string {
  return extension === 'csv'
    ? 'text/csv'
    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
}

/** Chapter and concept counts per stream, for the review screen's tiles. */
export function countsByStream(
  streams: SyllabusStream[],
): {streamCode: string; chapters: number; topics: number; concepts: number}[] {
  return streams.map((stream) => ({
    streamCode: stream.streamCode,
    chapters: stream.chapters.length,
    topics: stream.chapters.reduce((total, chapter) => total + chapter.topics.length, 0),
    concepts: stream.chapters.reduce(
      (total, chapter) =>
        total + chapter.topics.reduce((sum, topic) => sum + topic.concepts.length, 0),
      0,
    ),
  }));
}
