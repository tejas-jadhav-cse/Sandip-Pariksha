import {PaperKind, type Prisma, PubStatus} from '@prisma/client';
import {AUDIT, audit} from '../audit';
import type {Difficulty, DifficultyCounts, DifficultyMix} from '../engine/difficulty';
import {prisma} from '../prisma';
import {liveExamUses} from '../questions/service';
import {deleteObject, getObject} from '../s3';
import {answerText} from './answer-text';
import {generatedFrom, isBuiltPaper} from './built';
import {emptyCellCount, releasableOnDelete, releaseQuestions} from './generate';
import {PaperError} from './errors';

export {PaperError, type PaperErrorCode} from './errors';

/**
 * Faculty Papers (D-126): a course's shared papers — previewing, publishing,
 * renaming and deleting them. They are made by the generator (`./generate`,
 * D-171); model papers and PYQs uploaded before that are still listed here
 * and behave as they did.
 *
 * A live exam paper's "Published" means ready for Create live exam, never
 * seen by students.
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
  /** Drawn from the bank, so its type is fixed. */
  built: boolean;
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
    liveExams: paper._count.liveExams,
  }));
}

function yearOf(settings: unknown): string | null {
  const raw = (settings ?? {}) as {pyqYear?: unknown};
  return typeof raw.pyqYear === 'string' && raw.pyqYear.trim() !== '' ? raw.pyqYear.trim() : null;
}

// ---------------------------------------------------------------------------
// Publish, edit, delete
// ---------------------------------------------------------------------------

/** The details form's own problems. */
function detailsProblems(form: PaperDetails): string[] {
  const problems: string[] = [];
  if (form.title.trim() === '') problems.push('Give the paper a title');
  if (!Number.isInteger(form.durationMin) || form.durationMin < 5 || form.durationMin > 600) {
    problems.push('Duration is a whole number of minutes, 5 to 600');
  }
  if (form.kind === 'PYQ' && !/\b(19|20)\d{2}\b/.test(form.pyqYear ?? '')) {
    problems.push('A PYQ needs its year, such as 2023 or March 2023');
  }
  return problems;
}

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
 * A half-filled draft from the old paper builder is refused — never a smaller
 * paper (spec §8.1). A live exam paper a live exam uses stays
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
  if (published && isBuiltPaper(paper.settings) && !generatedFrom(paper.settings)) {
    const empty = await emptyCellCount(actorId, id);
    if (empty > 0) {
      throw new PaperError(`${empty} parts of the blueprint are still short`, 'incomplete', {
        count: empty,
      });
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
  const problems = detailsProblems(details);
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

  // A live paper drawn from the bank reserved its questions; they go back.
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
  /** Drawn from the bank rather than uploaded. */
  built: boolean;
  /** The difficulty asked for and what the paper came to, when generated. */
  generated: {mix: DifficultyMix | null; difficulty: DifficultyCounts} | null;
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
      difficulty: Difficulty;
      /** Live exams that have run with this question in them. */
      liveUses: number;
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
              difficulty: true,
              concept: {select: {code: true}},
            },
          },
        },
      },
    },
  });
  if (!paper || paper.forUserId || !MANAGED_KINDS.includes(paper.kind)) return null;

  const uses = await liveExamUses(paper.items.map((item) => item.question.id));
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
      difficulty: question.difficulty,
      liveUses: uses.get(question.id) ?? 0,
    });
    bySection.set(item.section, list);
  }

  const made = generatedFrom(paper.settings);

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
    generated: made ? {mix: made.mix, difficulty: made.difficulty} : null,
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
