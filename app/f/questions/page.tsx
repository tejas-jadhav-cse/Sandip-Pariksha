import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {type Difficulty, PubStatus, type QSource, type QType} from '@prisma/client';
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
import {can} from '@/lib/rbac';
import {structureContext} from '@/lib/structure/context';
import {CourseSwitch} from '@/components/shell/CourseSwitcher';
import {
  chapterCoverage,
  countQuestions,
  listQuestions,
  readQuestionImport,
} from '@/lib/questions/service';
import {QUESTION_PAGE_SIZE, clampPage, pageNumber} from '@/lib/questions/query';
import {type QuestionSearch, resolveQuestionSearch} from './filters';

/**
 * The question bank (spec §12.3, §13.2).
 *
 * Everything lives in the URL — course, chapter, concept, type, difficulty,
 * source, status, the search and the page — and runs in the database, a page
 * of fifty at a time. There is no cap any more: a bank of ten thousand is two
 * hundred pages, every one of them reachable, and the search covers all of
 * it rather than the rows that happened to load.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('questions')};
}

export default async function QuestionsPage({
  searchParams,
}: {
  searchParams: Promise<QuestionSearch>;
}) {
  const me = await requireAction('questions.manage');
  const query = await searchParams;

  const {courses, streamId, subject, chapters, concepts, chapterId, conceptId, scope, filters} =
    await resolveQuestionSearch(query);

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

  const [total, waiting] = subject
    ? await Promise.all([
        countQuestions(filters),
        countQuestions({...scope, statuses: [PubStatus.DRAFT, PubStatus.IN_REVIEW]}),
      ])
    : [0, 0];
  const page = clampPage(pageNumber(query.page), total);
  const rows = subject
    ? await listQuestions(filters, QUESTION_PAGE_SIZE, (page - 1) * QUESTION_PAGE_SIZE)
    : [];

  const coverage = streamId ? await chapterCoverage(streamId) : [];
  const context = streamId ? await structureContext(streamId) : null;
  const job = query.import ? await readQuestionImport(query.import) : null;

  return (
    <CourseSwitch value={streamId} clear={['chapter', 'concept', 'import', 'page']}>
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
          used: query.used === 'yes' || query.used === 'no' ? query.used : null,
          q: query.q ?? null,
        }}
        paging={{page, pageSize: QUESTION_PAGE_SIZE, total}}
        waiting={waiting}
        mayApprove={can(me, 'questions.approve')}
        importJob={job ? toImportView(job) : null}
      />
    </CourseSwitch>
  );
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
