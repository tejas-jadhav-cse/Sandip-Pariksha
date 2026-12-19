import {PaperKind, type Prisma, PubStatus} from '@prisma/client';
import {audit} from '../audit';
import {buildPaperPreview, type PaperPreview} from '../importers/paper';
import {readWorkbook} from '../importers/table';
import {prisma} from '../prisma';
import {getObject, putObject} from '../s3';

import {createQuestionsFrom, questionImportContext} from '../questions/service';

/**
 * Uploading a fixed paper from the §13.3 workbook.
 *
 * Preview first, create second, the same way the question bank works — and
 * for a stronger reason here. A paper workbook is validated against the
 * stream's blueprint, so "Q4 has 9 questions, the board wants 10" is the
 * whole point of uploading it; creating the paper and telling the teacher
 * afterwards would be the wrong way round.
 *
 * Its questions go into the bank too, as PUBLISHED with the paper's own
 * source, because analytics are keyed on the question (spec §13.3) — a
 * live exam that produced no concept statistics would be a wasted exam.
 */

const IMPORT_KIND = 'paper';

export interface PaperJobSummary {
  fileName: string;
  title: string;
  items: number;
  errors: number;
}

export interface PaperJobView {
  id: string;
  fileName: string;
  preview: PaperPreview;
}

export async function createPaperImport(
  actorId: string,
  fileName: string,
  data: Uint8Array,
): Promise<PaperJobView> {
  const sheets = await readWorkbook(data, fileName);
  const preview = buildPaperPreview(sheets, await paperImportContext());

  const job = await prisma.importJob.create({
    data: {
      kind: IMPORT_KIND,
      fileKey: 'pending',
      status: 'PREVIEW',
      createdById: actorId,
      summary: {
        fileName,
        title: preview.cover?.title ?? '',
        items: preview.items.length,
        errors: preview.errors.length,
      } as unknown as Prisma.InputJsonValue,
      errors: preview.errors as unknown as Prisma.InputJsonValue,
    },
  });

  const extension = fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx';
  const fileKey = `imports/papers/${job.id}.${extension}`;
  await putObject(
    fileKey,
    data,
    extension === 'csv'
      ? 'text/csv'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  await prisma.importJob.update({where: {id: job.id}, data: {fileKey}});

  await audit({
    actorId,
    action: 'paper.previewed',
    entity: 'ImportJob',
    entityId: job.id,
    after: {fileName, items: preview.items.length, errors: preview.errors.length},
  });

  return {id: job.id, fileName, preview};
}

export async function readPaperImport(id: string): Promise<PaperJobView | null> {
  const job = await prisma.importJob.findUnique({where: {id}});
  if (!job || job.kind !== IMPORT_KIND) return null;

  const summary = (job.summary ?? {}) as unknown as PaperJobSummary;
  const fileName = summary.fileName ?? 'paper.xlsx';

  const sheets = await readWorkbook(await getObject(job.fileKey), fileName);
  return {id: job.id, fileName, preview: buildPaperPreview(sheets, await paperImportContext())};
}

export interface PaperImportResult {
  paperId: string;
  questions: number;
  items: number;
}

/** Why a previewed workbook could not become a paper; the screen translates it. */
export type PaperImportFailure = 'gone' | 'no-cover' | 'row-problems' | 'no-stream';

export class PaperImportError extends Error {
  constructor(
    readonly code: PaperImportFailure,
    message: string,
  ) {
    super(message);
    this.name = 'PaperImportError';
  }
}

/**
 * Creates the paper, its items and the questions behind them.
 *
 * Refuses a workbook with any row problem. The question bank imports the
 * good rows and reports the bad, which is right for a bank; a PAPER
 * with three questions missing is not a paper, and a teacher who starts a
 * live exam on it finds out in the hall.
 */
export async function commitPaperImport(
  actorId: string,
  id: string,
  kind: PaperKind = PaperKind.LIVE,
): Promise<PaperImportResult> {
  const job = await readPaperImport(id);
  if (!job) throw new PaperImportError('gone', 'That upload is no longer available');

  const {preview} = job;
  if (!preview.cover) {
    throw new PaperImportError('no-cover', 'The Paper sheet is missing or unreadable');
  }
  if (preview.errors.length > 0) {
    throw new PaperImportError(
      'row-problems',
      'Fix the rows with problems before creating the paper',
    );
  }

  const stream = await prisma.stream.findUnique({
    where: {code: preview.cover.streamCode},
    select: {id: true},
  });
  if (!stream) {
    throw new PaperImportError('no-stream', `No stream with code ${preview.cover.streamCode}`);
  }

  // The questions first: the paper's items point at them.
  //
  // A LIVE paper's questions are RESERVED, not PUBLISHED: a student must not
  // meet one in a practice mock the week before they sit it in a hall
  // (D-62). A model paper or a PYQ is practice material by its nature, so
  // those go straight into the bank.
  const created = await createQuestionsFrom(
    actorId,
    preview.items.map((item) => item.question),
    {
      status: kind === PaperKind.LIVE ? PubStatus.RESERVED : PubStatus.PUBLISHED,
      source: sourceFor(kind),
      pyqYear: preview.cover.pyqYear,
    },
  );

  const paper = await prisma.paper.create({
    data: {
      title: preview.cover.title,
      kind,
      streamId: stream.id,
      durationMin: preview.cover.durationMin,
      totalMarks: preview.cover.totalMarks,
      status: PubStatus.PUBLISHED,
      createdById: actorId,
      // No `forUserId`: this paper is the class's, not one student's.
      settings: {
        examScreen: true,
        instantFeedback: false,
        // Anti-cheating is for the hall. A model or previous-year paper is
        // sat at home, where alt-tabbing to a calculator is not cheating.
        integrity: kind === PaperKind.LIVE,
        // The Tests area badges a previous-year paper with its year (v2 §3).
        ...(preview.cover.pyqYear ? {pyqYear: preview.cover.pyqYear} : {}),
      },
      items: {
        create: preview.items.map((item, index) => ({
          section: item.section,
          position: item.position,
          questionId: created.ids[index]!,
          orGroup: item.orGroup,
        })),
      },
    },
    select: {id: true},
  });

  await prisma.importJob.update({where: {id}, data: {status: 'DONE'}});

  await audit({
    actorId,
    action: 'paper.imported',
    entity: 'Paper',
    entityId: paper.id,
    after: {title: preview.cover.title, items: preview.items.length, kind},
  });

  return {paperId: paper.id, questions: created.ids.length, items: preview.items.length};
}

function sourceFor(kind: PaperKind) {
  if (kind === PaperKind.PYQ) return 'PYQ' as const;
  if (kind === PaperKind.MODEL) return 'MODEL_PAPER' as const;
  return 'FACULTY' as const;
}

async function paperImportContext() {
  const [base, blueprints] = await Promise.all([questionImportContext(), blueprintsByStream()]);
  return {...base, blueprints};
}

async function blueprintsByStream() {
  const rows = await prisma.blueprint.findMany({
    where: {version: {status: 'ACTIVE'}},
    select: {data: true, subject: {select: {course: {select: {code: true}}}}},
  });

  return Object.fromEntries(
    rows.map((row) => [row.subject.course.code, row.data as never]),
  ) as Record<string, never>;
}
