import {Difficulty, PubStatus, QSource, QType, VersionStatus} from '@prisma/client';
import {QuestionsScreen} from '@/components/questions/QuestionsScreen';
import type {
  CoverageRowView,
  DifficultyCode,
  FilterOptions,
  ImportErrorView,
  ImportView,
  QuestionRowView,
  QuestionTypeCode,
  SourceCode,
  StatusCode,
} from '@/components/questions/types';
import {requireAction} from '@/lib/auth/current-user';
import {structureContext} from '@/lib/structure/context';
import {subjectForCourse} from '@/lib/structure/subject';
import {courseChoices, resolveCourse} from '@/lib/structure/courses';
import {CourseSwitch} from '@/components/shell/CourseSwitcher';
import {prisma} from '@/lib/prisma';
import {chapterCoverage, listQuestions, readQuestionImport} from '@/lib/questions/service';

/**
 * The question bank (spec §12.3, §13.2).
 *
 * The structural filters live in the URL — stream, chapter, concept, type,
 * difficulty, source, status — so a teacher can send a colleague "the Q4
 * questions still waiting on chapter 3" as a link, and so the query runs in
 * the database rather than over everything in the browser. The free-text
 * search is the one filter the client does, over the rows already loaded.
 */

/** The newest N, so a bank of ten thousand does not arrive in one page. */
const PAGE_SIZE = 500;

interface Search {
  course?: string;
  /** The old name for `course`, so a link someone saved still opens. */
  stream?: string;
  chapter?: string;
  concept?: string;
  type?: string;
  difficulty?: string;
  source?: string;
  status?: string;
  import?: string;
}

export default async function QuestionsPage({searchParams}: {searchParams: Promise<Search>}) {
  await requireAction('questions.manage');
  const query = await searchParams;

  // The course tabs (D-122): by id, which is what the tabs write, or by code,
  // which is what a person can type — `/f/questions?course=SCI` works too.
  const courses = await courseChoices();
  const streamId = resolveCourse(courses, query.course ?? query.stream)?.id ?? '';

  // The bank belongs to a **subject**, not to a course (M10A §2.1). Until
  // the context bar lets a teacher pick one, it is the course's first
  // subject, and the screen says which that is.
  const subject = streamId ? await subjectForCourse(streamId) : null;

  const chapters = subject
    ? await prisma.chapter.findMany({
        where: {subjectId: subject.id, version: {status: VersionStatus.ACTIVE}},
        orderBy: {number: 'asc'},
        select: {id: true, streamId: true, code: true, number: true, name: true},
      })
    : [];

  const chapterId = chapters.find((chapter) => chapter.id === query.chapter)?.id;

  const concepts = subject
    ? await prisma.concept.findMany({
        where: {
          version: {status: VersionStatus.ACTIVE},
          topic: {chapter: {subjectId: subject.id}},
        },
        orderBy: [{number: 'asc'}],
        select: {
          id: true,
          code: true,
          number: true,
          name: true,
          topic: {select: {chapterId: true}},
        },
      })
    : [];

  const conceptId = concepts.find((concept) => concept.id === query.concept)?.id;

  const options: FilterOptions = {
    streams: courses.map((course) => ({id: course.id, code: course.code, name: course.label})),
    chapters: chapters.map((chapter) => ({
      id: chapter.id,
      streamId: chapter.streamId,
      code: chapter.code,
      label: `${chapter.number} ${chapter.name}`,
    })),
    concepts: concepts.map((concept) => ({
      id: concept.id,
      chapterId: concept.topic.chapterId,
      code: concept.code,
      label: `${concept.number} ${concept.name}`,
    })),
  };

  const rows = await listQuestions(
    {
      streamId: streamId || undefined,
      subjectId: subject?.id,
      chapterId,
      conceptId,
      type: asEnum(QType, query.type),
      difficulty: asEnum(Difficulty, query.difficulty),
      source: asEnum(QSource, query.source),
      status: asEnum(PubStatus, query.status),
    },
    PAGE_SIZE,
  );

  const coverage = streamId ? await chapterCoverage(streamId) : [];
  const context = streamId ? await structureContext(streamId) : null;
  const job = query.import ? await readQuestionImport(query.import) : null;

  return (
    <CourseSwitch value={streamId} clear={['chapter', 'concept', 'import']}>
      <QuestionsScreen
        questions={rows as QuestionRowView[]}
        coverage={coverage as CoverageRowView[]}
        context={context}
        options={options}
        selected={{
          stream: streamId,
          chapter: chapterId ?? null,
          concept: conceptId ?? null,
          type: query.type ?? null,
          difficulty: query.difficulty ?? null,
          source: query.source ?? null,
          status: query.status ?? null,
        }}
        importJob={job ? toImportView(job) : null}
        pageSize={PAGE_SIZE}
      />
    </CourseSwitch>
  );
}

/** A search parameter is whatever the URL says; only a real enum value passes. */
function asEnum<T extends Record<string, string>>(
  values: T,
  wanted: string | undefined,
): T[keyof T] | undefined {
  if (!wanted) return undefined;
  return Object.values(values).includes(wanted) ? (wanted as T[keyof T]) : undefined;
}

type Job = NonNullable<Awaited<ReturnType<typeof readQuestionImport>>>;

function toImportView(job: Job): ImportView {
  const errors: ImportErrorView[] = job.preview.errors.flatMap((row) =>
    row.problems.map((problem, index) => ({
      key: `${row.sheetName}-${row.rowNumber}-${index}`,
      sheetName: row.sheetName,
      rowNumber: row.rowNumber,
      conceptCode: row.conceptCode,
      preview: row.preview,
      problem,
    })),
  );

  return {
    id: job.id,
    fileName: job.fileName,
    imagesFileName: job.imagesFileName,
    totalRows: job.preview.totalRows,
    ready: job.preview.questions.length,
    errors,
    sheets: job.preview.sheets.map((sheet) => ({
      sheetName: sheet.sheetName,
      type: sheet.type,
      totalRows: sheet.totalRows,
      ready: sheet.ready,
      errors: sheet.errors,
      missingColumns: sheet.missingColumns,
    })),
    ignoredSheets: job.preview.ignoredSheets,
    missingImages: job.preview.images.missing,
  };
}

/**
 * The client's string unions have to stay in step with the Prisma enums, and
 * nothing at runtime would notice if they drifted. These lines fail the build
 * instead.
 */
const _typesMatch: Record<QType, QuestionTypeCode> = {
  FIB: 'FIB',
  TF: 'TF',
  MCQ1: 'MCQ1',
  MCQ2: 'MCQ2',
  MCQ3: 'MCQ3',
  MATCH: 'MATCH',
  SHORT: 'SHORT',
  CODE: 'CODE',
};
const _difficultiesMatch: Record<Difficulty, DifficultyCode> = {
  EASY: 'EASY',
  MEDIUM: 'MEDIUM',
  HARD: 'HARD',
};
const _sourcesMatch: Record<QSource, SourceCode> = {
  FACULTY: 'FACULTY',
  PYQ: 'PYQ',
  MODEL_PAPER: 'MODEL_PAPER',
  TEXTBOOK: 'TEXTBOOK',
  SAMPLE: 'SAMPLE',
};
const _statusesMatch: Record<PubStatus, StatusCode> = {
  DRAFT: 'DRAFT',
  IN_REVIEW: 'IN_REVIEW',
  PUBLISHED: 'PUBLISHED',
  RESERVED: 'RESERVED',
  ARCHIVED: 'ARCHIVED',
};
void _typesMatch;
void _difficultiesMatch;
void _sourcesMatch;
void _statusesMatch;
