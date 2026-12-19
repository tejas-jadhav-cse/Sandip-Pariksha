import {PaperKind, type Prisma, PubStatus, QSource} from '@prisma/client';
import {AUDIT, audit} from '../audit';
import type {Blueprint} from '../engine/blueprint';
import {
  type PaperPreview,
  type UploadedPaperCover,
  buildUploadedPaperPreview,
} from '../importers/paper';
import {readWorkbook} from '../importers/table';
import {prisma} from '../prisma';
import {createQuestionsFrom, questionImportContext} from '../questions/service';
import {deleteObject, getObject, putObject} from '../s3';
import {subjectForCourse} from '../structure/subject';
import {answerText} from './answer-text';
import {builtPaperCompleteness, releasableOnDelete, releaseQuestions} from './build';
import {type BuildLock, buildLock, isBuiltPaper} from './builder';
import {PaperError} from './errors';

export {PaperError, type PaperErrorCode} from './errors';

/**
 * Faculty Papers (D-126): model papers and PYQs, per course.
 *
 * Built on what was already here — the §13.3 importer (`lib/importers/paper`),
 * the bank's row validation and `createQuestionsFrom`, and the student Tests
 * → Papers list that shows every PUBLISHED model paper and PYQ of a course.
 * What is new is the screen, the form-driven upload with a Section column,
 * publishing, editing details, deleting, and the optional original PDF.
 *
 * A paper is created as a DRAFT so a teacher can preview it; Publish puts it
 * in front of students. Its questions go into the bank PUBLISHED, tagged with
 * the paper's source and year, and — unless the teacher said not to — into
 * Practice as well.
 *
 * The paper builder (`./build`) adds papers placed from the bank, model
 * papers and live exam papers, so the list carries LIVE papers too: a live
 * paper's "Published" means ready for Create live exam, never seen by
 * students.
 */

export type FixedKind = 'MODEL' | 'PYQ';
export type ListedKind = FixedKind | 'LIVE';

export interface PaperRow {
  id: string;
  title: string;
  kind: ListedKind;
  pyqYear: string | null;
  durationMin: number | null;
  totalMarks: number;
  status: 'DRAFT' | 'PUBLISHED';
  attempts: number;
  questions: number;
  hasPdf: boolean;
  createdAt: Date;
  /** Placed in the paper builder; it opens there while it is an unused Draft. */
  built: boolean;
  /** Why the builder shows it read-only, or null when it can be edited. */
  lock: BuildLock;
  liveExams: number;
}

/** Kinds students can open from Tests → Papers (and download the PDF of). */
const KINDS: readonly PaperKind[] = [PaperKind.MODEL, PaperKind.PYQ];
/** Kinds the Papers screen lists and manages: those, and live exam papers. */
const MANAGED_KINDS: readonly PaperKind[] = [...KINDS, PaperKind.LIVE];

/** A course's model papers, PYQs and live exam papers, newest first, with how often each was sat. */
export async function papersForCourse(courseId: string): Promise<PaperRow[]> {
  const papers = await prisma.paper.findMany({
    where: {streamId: courseId, forUserId: null, kind: {in: [...MANAGED_KINDS]}},
    orderBy: {createdAt: 'desc'},
    select: {
      id: true,
      title: true,
      kind: true,
      settings: true,
      durationMin: true,
      totalMarks: true,
      status: true,
      pdfKey: true,
      createdAt: true,
      _count: {
        select: {items: true, attempts: {where: {isPreview: false}}, liveExams: true},
      },
    },
  });

  return papers.map((paper) => ({
    id: paper.id,
    title: paper.title,
    kind: paper.kind as ListedKind,
    pyqYear: yearOf(paper.settings),
    durationMin: paper.durationMin,
    totalMarks: paper.totalMarks,
    status: paper.status === PubStatus.PUBLISHED ? 'PUBLISHED' : 'DRAFT',
    attempts: paper._count.attempts,
    questions: paper._count.items,
    hasPdf: Boolean(paper.pdfKey),
    createdAt: paper.createdAt,
    built: isBuiltPaper(paper.settings),
    lock: buildLock({
      status: paper.status,
      attempts: paper._count.attempts,
      liveExams: paper._count.liveExams,
    }),
    liveExams: paper._count.liveExams,
  }));
}

function yearOf(settings: unknown): string | null {
  const raw = (settings ?? {}) as {pyqYear?: unknown};
  return typeof raw.pyqYear === 'string' && raw.pyqYear.trim() !== '' ? raw.pyqYear.trim() : null;
}

// ---------------------------------------------------------------------------
// Upload: preview, then create
// ---------------------------------------------------------------------------

const IMPORT_KIND = 'paper-upload';

export interface UploadForm {
  courseId: string;
  kind: FixedKind;
  title: string;
  durationMin: number;
  pyqYear: string | null;
}

interface StoredUpload extends UploadForm {
  fileName: string;
  pdfKey: string | null;
}

/** The form's own problems, before the file is looked at. */
export function formProblems(form: UploadForm): string[] {
  const problems: string[] = [];
  if (form.title.trim() === '') problems.push('Give the paper a title');
  if (!Number.isInteger(form.durationMin) || form.durationMin < 10 || form.durationMin > 300) {
    problems.push('Duration is a whole number of minutes, 10 to 300');
  }
  if (form.kind === 'PYQ' && !/\b(19|20)\d{2}\b/.test(form.pyqYear ?? '')) {
    problems.push('A PYQ needs its year, such as 2023 or March 2023');
  }
  return problems;
}

export interface UploadView {
  id: string;
  preview: PaperPreview;
}

/**
 * Stores the workbook (and the PDF, if any) and checks it. Nothing is created
 * until the teacher confirms.
 */
export async function previewPaperUpload(
  actorId: string,
  form: UploadForm,
  file: {name: string; data: Uint8Array},
  pdf: {data: Uint8Array} | null,
): Promise<UploadView> {
  const course = await prisma.stream.findUnique({
    where: {id: form.courseId},
    select: {code: true},
  });
  if (!course) throw new PaperError('That course is no longer there', 'courseGone');

  const preview = await previewOf(course.code, form, file.name, file.data);

  const job = await prisma.importJob.create({
    data: {kind: IMPORT_KIND, fileKey: 'pending', status: 'PREVIEW', createdById: actorId},
  });
  const fileKey = `imports/papers/${job.id}.xlsx`;
  await putObject(
    fileKey,
    file.data,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  const pdfKey = pdf ? `imports/papers/${job.id}.pdf` : null;
  if (pdf && pdfKey) await putObject(pdfKey, pdf.data, 'application/pdf');

  const stored: StoredUpload = {...form, fileName: file.name, pdfKey};
  await prisma.importJob.update({
    where: {id: job.id},
    data: {
      fileKey,
      summary: stored as unknown as Prisma.InputJsonValue,
      errors: preview.errors as unknown as Prisma.InputJsonValue,
    },
  });

  await audit({
    actorId,
    action: AUDIT.paperPreviewed,
    entity: 'ImportJob',
    entityId: job.id,
    after: {title: form.title, kind: form.kind, items: preview.items.length},
  });

  return {id: job.id, preview};
}

async function previewOf(
  streamCode: string,
  form: UploadForm,
  fileName: string,
  data: Uint8Array,
): Promise<PaperPreview> {
  const sheets = await readWorkbook(data, fileName);
  const cover: UploadedPaperCover = {
    title: form.title.trim(),
    streamCode,
    kind: form.kind,
    durationMin: form.durationMin,
    pyqYear: form.kind === 'PYQ' ? (form.pyqYear?.trim() ?? null) : null,
  };
  return buildUploadedPaperPreview(sheets, await questionImportContext(), cover);
}

/**
 * Creates the paper (as a DRAFT), its items, and the questions behind them.
 * Refuses a file with any problem: a paper two questions short is not a paper.
 */
export async function commitPaperUpload(
  actorId: string,
  jobId: string,
  inPractice: boolean,
): Promise<{paperId: string; questions: number}> {
  const job = await prisma.importJob.findUnique({where: {id: jobId}});
  if (!job || job.kind !== IMPORT_KIND || job.status !== 'PREVIEW') {
    throw new PaperError('That upload is no longer available', 'uploadGone');
  }
  const stored = job.summary as unknown as StoredUpload;
  const course = await prisma.stream.findUnique({
    where: {id: stored.courseId},
    select: {id: true, code: true},
  });
  if (!course) throw new PaperError('That course is no longer there', 'courseGone');

  const preview = await previewOf(
    course.code,
    stored,
    stored.fileName,
    await getObject(job.fileKey),
  );
  if (!preview.ok || !preview.cover) {
    throw new PaperError('Fix the problems in the file before creating the paper', 'fixFile');
  }

  const kind = stored.kind === 'PYQ' ? PaperKind.PYQ : PaperKind.MODEL;
  const pyqYear = kind === PaperKind.PYQ ? (stored.pyqYear?.trim() ?? null) : null;

  const created = await createQuestionsFrom(
    actorId,
    preview.items.map((item) => item.question),
    {
      // Model papers and PYQs are practice material by nature (D-62); the
      // teacher's answer decides whether Practice and mock tests draw them.
      status: PubStatus.PUBLISHED,
      source: kind === PaperKind.PYQ ? QSource.PYQ : QSource.MODEL_PAPER,
      pyqYear,
      inPractice,
    },
  );

  const paper = await prisma.paper.create({
    data: {
      title: preview.cover.title,
      kind,
      streamId: course.id,
      durationMin: stored.durationMin,
      totalMarks: preview.totalMarks,
      status: PubStatus.DRAFT,
      createdById: actorId,
      pdfKey: stored.pdfKey,
      settings: {
        examScreen: true,
        instantFeedback: false,
        integrity: false,
        ...(pyqYear ? {pyqYear} : {}),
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

  await prisma.importJob.update({where: {id: jobId}, data: {status: 'DONE'}});
  await audit({
    actorId,
    action: AUDIT.paperUploaded,
    entity: 'Paper',
    entityId: paper.id,
    after: {
      title: preview.cover.title,
      kind,
      pyqYear,
      questions: created.ids.length,
      inPractice,
      hasPdf: Boolean(stored.pdfKey),
    },
  });

  return {paperId: paper.id, questions: created.ids.length};
}

// ---------------------------------------------------------------------------
// Publish, edit, delete
// ---------------------------------------------------------------------------

async function ownPaper(id: string) {
  const paper = await prisma.paper.findUnique({
    where: {id},
    select: {
      id: true,
      title: true,
      kind: true,
      status: true,
      settings: true,
      durationMin: true,
      forUserId: true,
      pdfKey: true,
      _count: {select: {attempts: {where: {isPreview: false}}, liveExams: true}},
    },
  });
  if (!paper || paper.forUserId || !MANAGED_KINDS.includes(paper.kind)) {
    throw new PaperError('That paper is no longer there', 'paperGone');
  }
  return paper;
}

/**
 * Publish puts it in student Tests → Papers (a live exam paper: in Create
 * live exam's picker); unpublish takes it out again.
 *
 * A built paper is published only when every blueprint cell is filled — never
 * a smaller paper (spec §8.1). A live exam paper a live exam uses stays
 * published: the exam is built on it.
 */
export async function setPaperPublished(
  actorId: string,
  id: string,
  published: boolean,
): Promise<void> {
  const paper = await ownPaper(id);
  const status = published ? PubStatus.PUBLISHED : PubStatus.DRAFT;
  if (paper.status === status) return;
  if (published && isBuiltPaper(paper.settings)) {
    const state = await builtPaperCompleteness(actorId, id);
    if (!state.complete) {
      throw new PaperError(
        `${state.shortCells.length} parts of the blueprint are still short`,
        'incomplete',
        {count: state.shortCells.length},
      );
    }
  }
  if (!published && paper.kind === PaperKind.LIVE && paper._count.liveExams > 0) {
    throw new PaperError(
      'A live exam uses this paper. Delete the live exam first.',
      'liveExamUses',
    );
  }
  await prisma.paper.update({where: {id}, data: {status}});
  await audit({
    actorId,
    action: published ? AUDIT.paperPublished : AUDIT.paperUnpublished,
    entity: 'Paper',
    entityId: id,
    before: {status: paper.status},
    after: {status},
  });
}

export interface PaperDetails {
  title: string;
  durationMin: number;
  kind: FixedKind;
  pyqYear: string | null;
}

export async function updatePaperDetails(
  actorId: string,
  id: string,
  details: PaperDetails,
): Promise<void> {
  const paper = await ownPaper(id);
  const problems = formProblems({...details, courseId: ''});
  if (problems.length > 0) throw new PaperError(problems[0]!);

  // A live paper and a built one keep their kind: a live paper's questions are
  // held back for the hall, and a PYQ is transcribed, never built.
  const kind =
    paper.kind === PaperKind.LIVE || isBuiltPaper(paper.settings)
      ? paper.kind
      : details.kind === 'PYQ'
        ? PaperKind.PYQ
        : PaperKind.MODEL;
  const pyqYear = kind === PaperKind.PYQ ? (details.pyqYear?.trim() ?? null) : null;
  const settings = {...((paper.settings ?? {}) as Record<string, unknown>)};
  delete settings.pyqYear;
  if (pyqYear) settings.pyqYear = pyqYear;

  await prisma.paper.update({
    where: {id},
    data: {
      title: details.title.trim(),
      durationMin: details.durationMin,
      kind,
      settings: settings as Prisma.InputJsonValue,
    },
  });
  await audit({
    actorId,
    action: AUDIT.paperUpdated,
    entity: 'Paper',
    entityId: id,
    before: {
      title: paper.title,
      durationMin: paper.durationMin,
      kind: paper.kind,
      pyqYear: yearOf(paper.settings),
    },
    after: {title: details.title.trim(), durationMin: details.durationMin, kind, pyqYear},
  });
}

/**
 * Deletes a paper nobody has sat. Once a student has an attempt on it, it
 * holds their result: unpublish instead. Its questions stay in the bank.
 */
export async function deletePaper(actorId: string, id: string): Promise<void> {
  const paper = await ownPaper(id);
  if (paper._count.attempts > 0) {
    throw new PaperError(
      `${paper._count.attempts} ${paper._count.attempts === 1 ? 'student has' : 'students have'} sat this paper. Unpublish it instead; their results stay.`,
      'satPaper',
      {count: paper._count.attempts},
    );
  }
  if (paper._count.liveExams > 0) {
    throw new PaperError(
      'A live exam uses this paper. Delete the live exam first.',
      'liveExamUses',
    );
  }

  // A built live paper reserved questions from the bank; they go back to it.
  const releasable =
    paper.kind === PaperKind.LIVE && isBuiltPaper(paper.settings)
      ? await releasableOnDelete(id)
      : [];

  await prisma.$transaction([
    prisma.attempt.deleteMany({where: {paperId: id}}),
    prisma.testSeriesItem.deleteMany({where: {paperId: id}}),
    prisma.paper.delete({where: {id}}),
  ]);
  if (paper.pdfKey) await deleteObject(paper.pdfKey).catch(() => undefined);
  const released = await releaseQuestions(releasable);

  await audit({
    actorId,
    action: AUDIT.paperDeleted,
    entity: 'Paper',
    entityId: id,
    before: {title: paper.title, kind: paper.kind},
    ...(released > 0 ? {after: {releasedQuestions: released}} : {}),
  });
}

// ---------------------------------------------------------------------------
// Preview and the original PDF
// ---------------------------------------------------------------------------

export interface PaperPreviewView {
  id: string;
  title: string;
  kind: ListedKind;
  pyqYear: string | null;
  durationMin: number | null;
  totalMarks: number;
  status: 'DRAFT' | 'PUBLISHED';
  courseId: string;
  hasPdf: boolean;
  /** Placed in the paper builder, which opens it (read-only once used). */
  built: boolean;
  sections: {
    code: string;
    questions: {
      id: string;
      type: string;
      body: string;
      options: string[];
      answer: string;
      marks: number;
      orGroup: number | null;
      conceptCode: string;
    }[];
  }[];
}

/** The whole paper, read-only, with its answers — for the teacher's preview. */
export async function paperForPreview(id: string): Promise<PaperPreviewView | null> {
  const paper = await prisma.paper.findUnique({
    where: {id},
    select: {
      id: true,
      title: true,
      kind: true,
      settings: true,
      durationMin: true,
      totalMarks: true,
      status: true,
      streamId: true,
      forUserId: true,
      pdfKey: true,
      items: {
        orderBy: [{section: 'asc'}, {position: 'asc'}],
        select: {
          section: true,
          orGroup: true,
          question: {
            select: {
              id: true,
              type: true,
              body: true,
              options: true,
              answerKey: true,
              acceptedAnswers: true,
              modelAnswer: true,
              marks: true,
              concept: {select: {code: true}},
            },
          },
        },
      },
    },
  });
  if (!paper || paper.forUserId || !MANAGED_KINDS.includes(paper.kind)) return null;

  const bySection = new Map<string, PaperPreviewView['sections'][number]['questions']>();
  for (const item of paper.items) {
    const question = item.question;
    const options = Array.isArray(question.options) ? (question.options as string[]) : [];
    const list = bySection.get(item.section) ?? [];
    list.push({
      id: question.id,
      type: question.type,
      body: question.body,
      options,
      answer: answerText(question.type, question.answerKey, options, question.modelAnswer),
      marks: question.marks,
      orGroup: item.orGroup,
      conceptCode: question.concept.code,
    });
    bySection.set(item.section, list);
  }

  return {
    id: paper.id,
    title: paper.title,
    kind: paper.kind as ListedKind,
    pyqYear: yearOf(paper.settings),
    durationMin: paper.durationMin,
    totalMarks: paper.totalMarks,
    status: paper.status === PubStatus.PUBLISHED ? 'PUBLISHED' : 'DRAFT',
    courseId: paper.streamId,
    hasPdf: Boolean(paper.pdfKey),
    built: isBuiltPaper(paper.settings),
    sections: SECTION_ORDER.filter((code) => bySection.has(code)).map((code) => ({
      code,
      questions: bySection.get(code)!,
    })),
  };
}

const SECTION_ORDER = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8A', 'Q8B'];

/**
 * The original PDF's bytes, for whoever may open the paper: faculty always;
 * a student only for a published paper of their own course.
 */
export async function paperPdf(
  id: string,
  viewer: {role: string; streamCode: string | null},
): Promise<{data: Uint8Array; title: string} | null> {
  const paper = await prisma.paper.findUnique({
    where: {id},
    select: {
      title: true,
      status: true,
      pdfKey: true,
      forUserId: true,
      kind: true,
      stream: {select: {code: true}},
    },
  });
  if (!paper?.pdfKey || paper.forUserId || !KINDS.includes(paper.kind)) return null;
  if (viewer.role === 'STUDENT') {
    if (paper.status !== PubStatus.PUBLISHED) return null;
    if (paper.stream.code !== viewer.streamCode) return null;
  }
  return {data: await getObject(paper.pdfKey), title: paper.title};
}

/** The blueprint's paper length, the duration the upload form starts from. */
export async function blueprintDuration(courseId: string): Promise<number> {
  const subject = await subjectForCourse(courseId);
  if (!subject) return 150;
  const row = await prisma.blueprint.findFirst({
    where: {subjectId: subject.id, version: {status: 'ACTIVE'}},
    select: {data: true},
  });
  return (row?.data as unknown as Blueprint | undefined)?.durationMin ?? 150;
}
