import {Difficulty, Prisma, PubStatus, QSource, QType, VersionStatus} from '@prisma/client';
import {unzipSync} from 'fflate';
import {AUDIT, audit, auditMany} from '../audit';
import {
  type Blueprint,
  type BlueprintSection,
  type SectionCode,
  questionsForCell,
} from '../engine/blueprint';
import {
  type ConceptRef,
  type DraftQuestion,
  type QuestionImportContext,
  type QuestionPreview,
  buildQuestionPreview,
  baseName,
} from '../importers/questions';
import {readWorkbook} from '../importers/table';
import {prisma} from '../prisma';
import {paperHasQuestion} from '../attempts/paper-items';
import {subjectForCourse} from '../structure/subject';
import {deleteObject, getObject, putObject} from '../s3';
import {mimeForFile} from '../files';
import type {QuestionTypeCode} from './definition';
import {marksForType, sectionsInOrder} from './sections';

/**
 * The question bank (spec §12.3, §13.2) — faculty and super admin.
 *
 * Two halves. The import half mirrors the syllabus one: a file is stored, a
 * preview is computed from the stored file, and the confirm step re-reads and
 * re-validates rather than trusting anything the browser posts back (D-31).
 * The bank half is ordinary CRUD, with one rule running through it — a question
 * reaches a student only once a person has approved it (spec §13.2), so
 * everything imports as DRAFT.
 */

const IMPORT_KIND = 'questions';

/** Why the bank refused; a message key under `questions.error`. */
export type QuestionErrorCode =
  | 'importGone'
  | 'noUsableRows'
  | 'conceptMissing'
  | 'noBlueprint'
  | 'noSection'
  | 'questionGone'
  | 'unpublishFirst'
  | 'inSatPaper';

/**
 * A refusal a teacher can act on. `code` lets the screen say it in the
 * teacher's language; the English message is for logs and tests.
 */
export class QuestionError extends Error {
  constructor(
    message: string,
    readonly code: QuestionErrorCode,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Context: the live syllabus and its blueprints
// ---------------------------------------------------------------------------

/**
 * Concepts and blueprints of the ACTIVE syllabus versions.
 *
 * Only active ones: a question filed against a draft version would belong to a
 * syllabus no paper can be generated from, and against a retired one it would
 * be marked into last year's chapters.
 */
export async function questionImportContext(): Promise<QuestionImportContext> {
  const versions = await prisma.syllabusVersion.findMany({
    where: {status: VersionStatus.ACTIVE},
    select: {id: true},
  });
  const versionIds = versions.map((version) => version.id);

  const concepts = await prisma.concept.findMany({
    where: {versionId: {in: versionIds}},
    select: {
      id: true,
      code: true,
      name: true,
      topic: {
        select: {chapter: {select: {code: true, name: true, stream: {select: {code: true}}}}},
      },
    },
  });

  const map = new Map<string, ConceptRef>();
  for (const concept of concepts) {
    map.set(concept.code.toUpperCase(), {
      id: concept.id,
      code: concept.code,
      name: concept.name,
      chapterCode: concept.topic.chapter.code,
      chapterName: concept.topic.chapter.name,
      streamCode: concept.topic.chapter.stream.code,
    });
  }

  const blueprintRows = await prisma.blueprint.findMany({
    where: {versionId: {in: versionIds}},
    include: {subject: {select: {course: {select: {code: true}}}}},
  });
  const blueprints: Record<string, Blueprint> = {};
  for (const row of blueprintRows) {
    blueprints[row.subject.course.code] = row.data as unknown as Blueprint;
  }

  return {concepts: map, blueprints};
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export interface QuestionJobView {
  id: string;
  fileName: string;
  imagesFileName: string | null;
  preview: QuestionPreview;
}

interface QuestionJobSummary {
  fileName: string;
  imagesFileName?: string;
  imagesKey?: string;
  totalRows: number;
  ready: number;
  errors: number;
  imported?: number;
}

/**
 * Stores the workbook (and the images ZIP, if there is one) and previews it.
 *
 * The file is kept because the confirm step re-reads it. A preview held in the
 * job row and trusted later would be a way to import rows that were never in
 * any file.
 */
export async function createQuestionImport(
  actorId: string,
  fileName: string,
  data: Uint8Array,
  images?: {fileName: string; data: Uint8Array},
): Promise<QuestionJobView> {
  const imageNames = images ? namesInZip(images.data) : undefined;
  const sheets = await readWorkbook(data, fileName);
  const preview = buildQuestionPreview(sheets, {
    ...(await questionImportContext()),
    imageNames,
  });

  const extension = fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx';
  const summary: QuestionJobSummary = {
    fileName,
    totalRows: preview.totalRows,
    ready: preview.questions.length,
    errors: preview.errors.length,
  };

  const job = await prisma.importJob.create({
    data: {
      kind: IMPORT_KIND,
      fileKey: 'pending',
      status: 'PREVIEW',
      createdById: actorId,
      summary: summary as unknown as Prisma.InputJsonValue,
      errors: preview.errors as unknown as Prisma.InputJsonValue,
    },
  });

  const fileKey = `imports/questions/${job.id}.${extension}`;
  await putObject(fileKey, data, contentTypeFor(extension));

  let imagesKey: string | undefined;
  if (images) {
    imagesKey = `imports/questions/${job.id}-images.zip`;
    await putObject(imagesKey, images.data, 'application/zip');
    summary.imagesFileName = images.fileName;
    summary.imagesKey = imagesKey;
  }

  await prisma.importJob.update({
    where: {id: job.id},
    data: {fileKey, summary: summary as unknown as Prisma.InputJsonValue},
  });

  await audit({
    actorId,
    action: AUDIT.questionsPreviewed,
    entity: 'ImportJob',
    entityId: job.id,
    after: {fileName, ready: preview.questions.length, errors: preview.errors.length},
  });

  return {
    id: job.id,
    fileName,
    imagesFileName: images?.fileName ?? null,
    preview,
  };
}

export async function readQuestionImport(id: string): Promise<QuestionJobView | null> {
  const job = await prisma.importJob.findUnique({where: {id}});
  if (!job || job.kind !== IMPORT_KIND) return null;

  const summary = (job.summary ?? {}) as unknown as QuestionJobSummary;
  const fileName = summary.fileName ?? 'questions.xlsx';

  const data = await getObject(job.fileKey);
  const imageNames = summary.imagesKey ? namesInZip(await getObject(summary.imagesKey)) : undefined;

  const sheets = await readWorkbook(data, fileName);
  const preview = buildQuestionPreview(sheets, {
    ...(await questionImportContext()),
    imageNames,
  });

  return {
    id: job.id,
    fileName,
    imagesFileName: summary.imagesFileName ?? null,
    preview,
  };
}

export interface QuestionImportResult {
  created: number;
  images: number;
  byType: Record<string, number>;
}

/**
 * Writes the good rows into the bank as DRAFT.
 *
 * Rows with problems are left out; the preview has already named them, and a
 * teacher who uploads two hundred questions with three typos should get the
 * hundred and ninety-seven.
 */
export async function commitQuestionImport(
  actorId: string,
  id: string,
): Promise<QuestionImportResult> {
  const job = await readQuestionImport(id);
  if (!job) throw new QuestionError('That import is no longer available', 'importGone');

  const drafts = job.preview.questions;
  if (drafts.length === 0) throw new QuestionError('The file has no usable rows', 'noUsableRows');

  const created = await prisma.$transaction(
    drafts.map((draft) =>
      prisma.question.create({
        data: toCreateInput(draft, actorId),
        select: {id: true, type: true},
      }),
    ),
  );

  const images = await storeImages(
    id,
    drafts,
    created.map((question) => question.id),
  );

  const byType: Record<string, number> = {};
  for (const question of created) byType[question.type] = (byType[question.type] ?? 0) + 1;

  const summary = {
    fileName: job.fileName,
    totalRows: job.preview.totalRows,
    ready: drafts.length,
    errors: job.preview.errors.length,
    imported: created.length,
  };
  await prisma.importJob.update({
    where: {id},
    data: {status: 'DONE', summary: summary as unknown as Prisma.InputJsonValue},
  });

  await audit({
    actorId,
    action: AUDIT.questionsImported,
    entity: 'ImportJob',
    entityId: id,
    after: {created: created.length, images, byType},
  });

  return {created: created.length, images, byType};
}

/**
 * Writes a batch of drafts into the bank, returning their ids IN ORDER.
 *
 * The paper importer needs this (§13.3): a paper's items point at the
 * questions the same workbook created, so the order has to be the order the
 * drafts came in. The overrides exist because a paper's questions are
 * PUBLISHED on arrival — a live exam cannot wait for an approval queue — and
 * carry the paper's own source so analytics can tell a PYQ from a mock.
 */
export async function createQuestionsFrom(
  actorId: string,
  drafts: readonly DraftQuestion[],
  overrides: {
    status?: PubStatus;
    source?: QSource;
    pyqYear?: string | null;
    /** False keeps them out of Practice and generated mock tests (D-126). */
    inPractice?: boolean;
  } = {},
): Promise<{ids: string[]}> {
  if (drafts.length === 0) return {ids: []};

  const created = await prisma.$transaction(
    drafts.map((draft) =>
      prisma.question.create({
        data: {
          ...toCreateInput(draft, actorId),
          ...(overrides.status ? {status: overrides.status} : {}),
          ...(overrides.source ? {source: overrides.source} : {}),
          ...(overrides.pyqYear !== undefined ? {pyqYear: overrides.pyqYear} : {}),
          ...(overrides.inPractice !== undefined ? {inPractice: overrides.inPractice} : {}),
        },
        select: {id: true},
      }),
    ),
  );

  return {ids: created.map((question) => question.id)};
}

function toCreateInput(draft: DraftQuestion, actorId: string): Prisma.QuestionUncheckedCreateInput {
  return {
    conceptId: draft.conceptId,
    type: QType[draft.type],
    body: draft.body,
    options: (draft.options ?? undefined) as Prisma.InputJsonValue | undefined,
    answerKey: (draft.answerKey ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    acceptedAnswers: draft.acceptedAnswers,
    modelAnswer: draft.modelAnswer,
    markingPoints: draft.markingPoints,
    marks: draft.marks,
    codeLanguage: draft.codeLanguage,
    difficulty: Difficulty[draft.difficulty],
    source: QSource[draft.source],
    pyqYear: draft.pyqYear,
    explanation: draft.explanation,
    // Everything imports as a draft; a person approves it (spec §13.2).
    status: PubStatus.DRAFT,
    createdById: actorId,
  };
}

// ---------------------------------------------------------------------------
// Question images
// ---------------------------------------------------------------------------

/** Where one question's picture lives. */
export function questionImageKey(questionId: string, name: string): string {
  return `questions/${questionId}/${baseName(name)}`;
}

function namesInZip(data: Uint8Array): string[] {
  try {
    return Object.keys(unzipSync(data)).filter((path) => !path.endsWith('/'));
  } catch {
    return [];
  }
}

/**
 * Copies each question's pictures out of the ZIP and under that question's id.
 *
 * Stored per question rather than once per file name, so the access check on
 * the way out is the simple one — may this person see THIS question? — and so
 * deleting a question takes its pictures with it. Two questions sharing a
 * diagram store it twice; a diagram is a few kilobytes and the alternative is a
 * reference count nobody will maintain.
 */
async function storeImages(
  jobId: string,
  drafts: readonly DraftQuestion[],
  ids: readonly string[],
): Promise<number> {
  if (drafts.every((draft) => draft.images.length === 0)) return 0;

  const job = await prisma.importJob.findUnique({where: {id: jobId}});
  const summary = (job?.summary ?? {}) as unknown as QuestionJobSummary;
  if (!summary.imagesKey) return 0;

  let archive: Record<string, Uint8Array>;
  try {
    archive = unzipSync(await getObject(summary.imagesKey));
  } catch {
    return 0;
  }

  const byName = new Map<string, Uint8Array>();
  for (const [path, bytes] of Object.entries(archive)) {
    if (path.endsWith('/')) continue;
    byName.set(baseName(path).toLowerCase(), bytes);
  }

  let stored = 0;
  for (const [index, draft] of drafts.entries()) {
    const questionId = ids[index];
    if (!questionId) continue;

    for (const name of draft.images) {
      const bytes = byName.get(baseName(name).toLowerCase());
      const mime = mimeForFile(name);
      if (!bytes || !mime || mime === 'application/pdf') continue;
      await putObject(questionImageKey(questionId, name), bytes, mime);
      stored += 1;
    }
  }

  return stored;
}

// ---------------------------------------------------------------------------
// The bank
// ---------------------------------------------------------------------------

export interface QuestionFilters {
  streamId?: string;
  /** Set by the caller from the course's subject; narrows the bank to it. */
  subjectId?: string;
  chapterId?: string;
  conceptId?: string;
  type?: QType;
  difficulty?: Difficulty;
  source?: QSource;
  status?: PubStatus;
  /** Any of these statuses — "waiting for approval" is DRAFT or IN_REVIEW. */
  statuses?: PubStatus[];
  /** Words in the question, its concept's name or its concept code. */
  search?: string;
}

/**
 * The bank's filters as one Prisma condition, shared by the page of rows,
 * its count and "select all N matching", so the three can never disagree.
 */
export function questionWhere(filters: QuestionFilters): Prisma.QuestionWhereInput {
  const term = filters.search?.trim();
  return {
    type: filters.type,
    difficulty: filters.difficulty,
    source: filters.source,
    status: filters.statuses ? {in: filters.statuses} : filters.status,
    conceptId: filters.conceptId,
    ...(term
      ? {
          OR: [
            {body: {contains: term, mode: 'insensitive'}},
            {concept: {name: {contains: term, mode: 'insensitive'}}},
            {concept: {code: {contains: term, mode: 'insensitive'}}},
          ],
        }
      : {}),
    concept: {
      version: {status: VersionStatus.ACTIVE},
      topic: {
        chapterId: filters.chapterId,
        // By subject where we know it (M10A §2.1): a second subject in the
        // same course has its own chapters and its own bank.
        chapter: filters.subjectId
          ? {subjectId: filters.subjectId}
          : filters.streamId
            ? {streamId: filters.streamId}
            : undefined,
      },
    },
  };
}

/** How many questions match, for the page count and "select all N". */
export async function countQuestions(filters: QuestionFilters): Promise<number> {
  return prisma.question.count({where: questionWhere(filters)});
}

/** Every matching question's id — what "select all N matching" acts on. */
export async function questionIdsMatching(filters: QuestionFilters): Promise<string[]> {
  const rows = await prisma.question.findMany({where: questionWhere(filters), select: {id: true}});
  return rows.map((row) => row.id);
}

export interface QuestionRow {
  id: string;
  type: QType;
  body: string;
  conceptId: string;
  conceptCode: string;
  conceptName: string;
  chapterId: string;
  chapterCode: string;
  chapterName: string;
  streamCode: string;
  marks: number;
  difficulty: Difficulty;
  source: QSource;
  status: PubStatus;
  codeLanguage: string | null;
  hasImages: boolean;
  updatedAt: string;
}

/** The whole bank for the filters given, newest first. */
export async function listQuestions(
  filters: QuestionFilters,
  limit = 500,
  skip = 0,
): Promise<QuestionRow[]> {
  const questions = await prisma.question.findMany({
    where: questionWhere(filters),
    include: {
      concept: {
        select: {
          id: true,
          code: true,
          name: true,
          topic: {
            select: {
              chapter: {select: {id: true, code: true, name: true, stream: {select: {code: true}}}},
            },
          },
        },
      },
    },
    // The id breaks ties, so a page boundary never repeats or drops a row.
    orderBy: [{updatedAt: 'desc'}, {id: 'asc'}],
    take: limit,
    skip,
  });

  return questions.map((question) => ({
    id: question.id,
    type: question.type,
    body: question.body,
    conceptId: question.concept.id,
    conceptCode: question.concept.code,
    conceptName: question.concept.name,
    chapterId: question.concept.topic.chapter.id,
    chapterCode: question.concept.topic.chapter.code,
    chapterName: question.concept.topic.chapter.name,
    streamCode: question.concept.topic.chapter.stream.code,
    marks: question.marks,
    difficulty: question.difficulty,
    source: question.source,
    status: question.status,
    codeLanguage: question.codeLanguage,
    hasImages: /!\[[^\]]*\]\(/.test(question.body),
    updatedAt: question.updatedAt.toISOString(),
  }));
}

export interface QuestionDetail extends QuestionRow {
  options: string[] | null;
  distractors: string[];
  answerKey: unknown;
  acceptedAnswers: string[];
  modelAnswer: string | null;
  markingPoints: string[];
  explanation: string | null;
  pyqYear: string | null;
}

export async function questionDetail(id: string): Promise<QuestionDetail | null> {
  const question = await prisma.question.findUnique({
    where: {id},
    include: {
      concept: {
        select: {
          id: true,
          code: true,
          name: true,
          topic: {
            select: {
              chapter: {select: {id: true, code: true, name: true, stream: {select: {code: true}}}},
            },
          },
        },
      },
    },
  });
  if (!question) return null;

  const options = Array.isArray(question.options)
    ? (question.options as unknown[]).filter((item): item is string => typeof item === 'string')
    : null;
  const distractors =
    question.options && !Array.isArray(question.options)
      ? ((question.options as {distractors?: unknown}).distractors ?? [])
      : [];

  return {
    id: question.id,
    type: question.type,
    body: question.body,
    conceptId: question.concept.id,
    conceptCode: question.concept.code,
    conceptName: question.concept.name,
    chapterId: question.concept.topic.chapter.id,
    chapterCode: question.concept.topic.chapter.code,
    chapterName: question.concept.topic.chapter.name,
    streamCode: question.concept.topic.chapter.stream.code,
    marks: question.marks,
    difficulty: question.difficulty,
    source: question.source,
    status: question.status,
    codeLanguage: question.codeLanguage,
    hasImages: /!\[[^\]]*\]\(/.test(question.body),
    updatedAt: question.updatedAt.toISOString(),
    options,
    distractors: Array.isArray(distractors)
      ? distractors.filter((item): item is string => typeof item === 'string')
      : [],
    answerKey: question.answerKey,
    acceptedAnswers: question.acceptedAnswers,
    modelAnswer: question.modelAnswer,
    markingPoints: question.markingPoints,
    explanation: question.explanation,
    pyqYear: question.pyqYear,
  };
}

export interface SaveQuestionInput {
  id?: string;
  conceptId: string;
  type: QuestionTypeCode;
  body: string;
  options: string[];
  distractors: string[];
  answerKey: unknown;
  acceptedAnswers: string[];
  modelAnswer: string | null;
  markingPoints: string[];
  explanation: string | null;
  difficulty: Difficulty;
  source: QSource;
  pyqYear: string | null;
  codeLanguage: string | null;
}

/**
 * Creates or updates one question.
 *
 * The marks are recomputed from the blueprint on every save rather than taken
 * from the form: marks are a property of the section a question sits in, and a
 * posted number is a way to make a two-mark question worth twenty.
 */
export async function saveQuestion(actorId: string, input: SaveQuestionInput): Promise<string> {
  const concept = await prisma.concept.findUnique({
    where: {id: input.conceptId},
    select: {
      id: true,
      code: true,
      versionId: true,
      topic: {select: {chapter: {select: {streamId: true, stream: {select: {code: true}}}}}},
    },
  });
  if (!concept) throw new QuestionError('That concept does not exist', 'conceptMissing');

  const blueprintRow = await prisma.blueprint.findFirst({
    where: {
      versionId: concept.versionId,
      subject: {courseId: concept.topic.chapter.streamId},
    },
  });
  if (!blueprintRow) throw new QuestionError('That subject has no blueprint yet', 'noBlueprint');

  const blueprint = blueprintRow.data as unknown as Blueprint;
  const marks = marksForType(blueprint, input.type, input.codeLanguage);
  if (marks === null) {
    throw new QuestionError(
      'The blueprint does not describe the section this question goes in',
      'noSection',
    );
  }

  const options: Prisma.InputJsonValue | undefined =
    input.type === 'MATCH'
      ? input.distractors.length > 0
        ? {distractors: input.distractors}
        : undefined
      : input.options.length > 0
        ? input.options
        : undefined;

  const data = {
    conceptId: concept.id,
    type: QType[input.type],
    body: input.body,
    options,
    answerKey: (input.answerKey ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    acceptedAnswers: input.acceptedAnswers,
    modelAnswer: input.modelAnswer,
    markingPoints: input.markingPoints,
    marks,
    codeLanguage: input.codeLanguage,
    difficulty: input.difficulty,
    source: input.source,
    pyqYear: input.pyqYear,
    explanation: input.explanation,
  };

  if (input.id) {
    const before = await prisma.question.findUnique({where: {id: input.id}});
    if (!before) throw new QuestionError('That question is no longer there', 'questionGone');

    // Editing a published question sends it back for approval: a changed
    // answer key that stayed published would be marking papers tonight.
    const status = before.status === PubStatus.PUBLISHED ? PubStatus.IN_REVIEW : before.status;
    const after = await prisma.question.update({
      where: {id: input.id},
      data: {...data, status},
    });

    await audit({
      actorId,
      action: AUDIT.questionUpdated,
      entity: 'Question',
      entityId: after.id,
      before: {body: before.body, answerKey: before.answerKey, status: before.status},
      after: {body: after.body, answerKey: after.answerKey, status: after.status},
    });
    return after.id;
  }

  const question = await prisma.question.create({
    data: {...data, status: PubStatus.DRAFT, createdById: actorId},
  });
  await audit({
    actorId,
    action: AUDIT.questionCreated,
    entity: 'Question',
    entityId: question.id,
    after: {concept: concept.code, type: input.type, marks},
  });
  return question.id;
}

/** Approve, unpublish or archive a selection (spec §12.3). */
export async function setQuestionStatus(
  actorId: string,
  ids: readonly string[],
  status: PubStatus,
): Promise<number> {
  if (ids.length === 0) return 0;

  const before = await prisma.question.findMany({
    where: {id: {in: [...ids]}},
    select: {id: true, status: true},
  });
  if (before.length === 0) return 0;

  const changing = before.filter((question) => question.status !== status);
  if (changing.length === 0) return 0;

  const result = await prisma.question.updateMany({
    where: {id: {in: changing.map((question) => question.id)}},
    data: {status},
  });

  await auditMany(
    changing.map((question) => ({
      actorId,
      action:
        status === PubStatus.PUBLISHED
          ? AUDIT.questionApproved
          : status === PubStatus.ARCHIVED
            ? AUDIT.questionArchived
            : AUDIT.questionUpdated,
      entity: 'Question',
      entityId: question.id,
      before: {status: question.status},
      after: {status},
    })),
  );

  return result.count;
}

/** Removes a draft outright, with its pictures. */
export async function deleteQuestion(actorId: string, id: string): Promise<void> {
  const question = await prisma.question.findUnique({where: {id}});
  if (!question) return;
  if (question.status === PubStatus.PUBLISHED) {
    throw new QuestionError(
      'Unpublish it first, so nothing in flight loses its question',
      'unpublishFirst',
    );
  }
  // A generated paper lists its questions in JSON (D-117), which has no
  // foreign key to stop this; the check the key used to make is made here.
  if ((await prisma.paper.count({where: paperHasQuestion(id)})) > 0) {
    throw new QuestionError(
      'This question is in a paper a student has sat. Archive it instead.',
      'inSatPaper',
    );
  }

  const images = [...question.body.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].map((match) => match[1]);
  await prisma.question.delete({where: {id}});
  for (const name of images) {
    if (name) await deleteObject(questionImageKey(id, name));
  }

  await audit({
    actorId,
    action: AUDIT.questionDeleted,
    entity: 'Question',
    entityId: id,
    before: {type: question.type, body: question.body.slice(0, 120)},
  });
}

// ---------------------------------------------------------------------------
// Coverage
// ---------------------------------------------------------------------------

export interface CoverageCell {
  section: SectionCode;
  /** Questions a full paper needs from this chapter, OR options included. */
  need: number;
  /** Approved questions the bank actually holds. */
  have: number;
}

export interface ChapterCoverage {
  chapterId: string;
  chapterCode: string;
  chapterNumber: number;
  chapterName: string;
  cells: CoverageCell[];
  need: number;
  have: number;
  /** Questions waiting for someone to approve them. */
  pending: number;
  /** Cells the bank cannot fill even once. */
  shortCells: number;
  percent: number;
}

/**
 * How much of a stream's paper the approved bank could actually fill.
 *
 * Per blueprint cell, because that is the unit a paper is built from: a chapter
 * with two hundred Q1 questions and no Q4 questions looks healthy as a total
 * and cannot produce a paper. The faculty dashboard and the content screen both
 * read this (spec §12.3).
 */
export async function chapterCoverage(streamId: string): Promise<ChapterCoverage[]> {
  const stream = await prisma.stream.findUnique({
    where: {id: streamId},
    select: {id: true, code: true, standardId: true},
  });
  if (!stream) return [];

  const version = await prisma.syllabusVersion.findFirst({
    where: {standardId: stream.standardId, status: VersionStatus.ACTIVE},
    select: {id: true},
  });
  if (!version) return [];

  // Scoped to the subject, not the course: a second subject under the same
  // course has its own chapters and must not appear in this one's bank.
  const subject = await subjectForCourse(stream.id);
  if (!subject) return [];

  const blueprintRow = await prisma.blueprint.findFirst({
    where: {versionId: version.id, subjectId: subject.id},
  });
  const blueprint = blueprintRow ? (blueprintRow.data as unknown as Blueprint) : null;

  const chapters = await prisma.chapter.findMany({
    where: {versionId: version.id, subjectId: subject.id},
    orderBy: {number: 'asc'},
    select: {id: true, code: true, number: true, name: true},
  });

  const counts = await prisma.question.groupBy({
    by: ['type', 'status', 'codeLanguage', 'conceptId'],
    where: {concept: {versionId: version.id, topic: {chapter: {subjectId: subject.id}}}},
    _count: {_all: true},
  });

  const conceptChapter = new Map(
    (
      await prisma.concept.findMany({
        where: {versionId: version.id, topic: {chapter: {subjectId: subject.id}}},
        select: {id: true, topic: {select: {chapterId: true}}},
      })
    ).map((concept) => [concept.id, concept.topic.chapterId]),
  );

  /** chapterId → "TYPE|LANG|STATUS" → count */
  const tally = new Map<string, Map<string, number>>();
  for (const row of counts) {
    const chapterId = conceptChapter.get(row.conceptId);
    if (!chapterId) continue;
    const key = `${row.type}|${(row.codeLanguage ?? '').toUpperCase()}|${row.status}`;
    const forChapter = tally.get(chapterId) ?? new Map<string, number>();
    forChapter.set(key, (forChapter.get(key) ?? 0) + row._count._all);
    tally.set(chapterId, forChapter);
  }

  const sections = blueprint ? sectionsInOrder(blueprint) : [];

  return chapters.map((chapter) => {
    const forChapter = tally.get(chapter.id) ?? new Map<string, number>();

    const cells: CoverageCell[] = sections.map((section) => ({
      section: section.code,
      need: blueprint ? cellNeed(blueprint, chapter.code, section) : 0,
      have: held(forChapter, section, PubStatus.PUBLISHED),
    }));

    const pending = sections.reduce(
      (total, section) =>
        total +
        held(forChapter, section, PubStatus.DRAFT) +
        held(forChapter, section, PubStatus.IN_REVIEW),
      0,
    );

    const need = cells.reduce((total, cell) => total + cell.need, 0);
    const have = cells.reduce((total, cell) => total + Math.min(cell.have, cell.need), 0);

    return {
      chapterId: chapter.id,
      chapterCode: chapter.code,
      chapterNumber: chapter.number,
      chapterName: chapter.name,
      cells,
      need,
      have,
      pending,
      shortCells: cells.filter((cell) => cell.need > 0 && cell.have < cell.need).length,
      percent: need === 0 ? 100 : Math.round((have / need) * 100),
    };
  });
}

function cellNeed(blueprint: Blueprint, chapterCode: string, section: BlueprintSection): number {
  const base = blueprint.matrix[chapterCode]?.[section.code] ?? 0;
  const optional = blueprint.optionalMatrix[chapterCode]?.[section.code] ?? 0;
  return Math.ceil(questionsForCell(section, base + optional));
}

/**
 * Questions of the right type on hand — and, for Q8, in the right language.
 *
 * Q8A is HyperText Markup Language and Q8B is JavaScript in Science; counting
 * every CODE question against both would report a Science chapter as covered
 * while it had no JavaScript question at all.
 */
function held(
  forChapter: ReadonlyMap<string, number>,
  section: BlueprintSection,
  status: PubStatus,
): number {
  return section.type === 'CODE'
    ? sumMatching(forChapter, 'CODE', section.language.toUpperCase(), status)
    : sumMatching(forChapter, section.type, null, status);
}

function sumMatching(
  forChapter: ReadonlyMap<string, number>,
  type: string,
  language: string | null,
  status: PubStatus,
): number {
  let total = 0;
  for (const [key, count] of forChapter) {
    const [rowType, rowLanguage, rowStatus] = key.split('|');
    if (rowType !== type || rowStatus !== status) continue;
    if (language !== null && rowLanguage !== language) continue;
    total += count;
  }
  return total;
}

function contentTypeFor(extension: 'csv' | 'xlsx'): string {
  return extension === 'csv'
    ? 'text/csv'
    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
}
