import ExcelJS from 'exceljs';
import {auditExport, userForAction} from '@/lib/http';
import {studentProfile} from '@/lib/analytics/profile';

/**
 * One student's report as a workbook (spec §14.4).
 *
 * Four sheets, one per question a teacher gets asked at a parents' evening:
 * where they stand, which chapters are weak, which question types cost them
 * marks, and what they have actually sat.
 *
 * The private faculty note is NOT in it. It is a remark for a colleague, and
 * a file that leaves the building is exactly where it must not travel.
 */

export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
): Promise<Response> {
  const {user, refusal} = await userForAction('analytics.viewAll');
  if (refusal) return refusal;

  const {id} = await params;
  const profile = await studentProfile(id);
  if (!profile) return Response.json({ok: false, message: 'No such student'}, {status: 404});

  const {analytics, header} = profile;
  const book = new ExcelJS.Workbook();
  book.creator = 'Sandip University Junior College · IT Practice';
  book.created = new Date();

  const pct = (value: number | null) => (value === null ? '' : Math.round(value * 100) / 100);

  // --- Summary ------------------------------------------------------------
  const summary = book.addWorksheet('Summary');
  summary.columns = [
    {header: 'Field', key: 'field', width: 28},
    {header: 'Value', key: 'value', width: 40},
  ];
  for (const [field, value] of [
    ['PRN', header.prn],
    ['Name', header.fullName],
    ['Class', `${header.streamName} ${header.division}`],
    ['Batches', header.batchNames.join(', ')],
    ['Board readiness', `${analytics.readiness.score} / 100`],
    ['Weighted concept accuracy', `${analytics.readiness.conceptAccuracy}%`],
    ['Average full mock', analytics.mockAverage === null ? '' : analytics.mockAverage.toFixed(1)],
    [
      'Batch average full mock',
      profile.batchMockAverage === null ? '' : profile.batchMockAverage.toFixed(1),
    ],
    ['Syllabus attempted', `${analytics.conceptsAttempted} of ${analytics.conceptsTotal}`],
    ['Tests taken', analytics.testsTaken],
    ['Live exams attended', analytics.liveAttended],
    ['Integrity flags', analytics.integrityFlags],
  ] as const) {
    summary.addRow({field, value});
  }
  summary.getRow(1).font = {bold: true};

  // --- Chapters -----------------------------------------------------------
  const chapters = book.addWorksheet('Chapters');
  chapters.columns = [
    {header: 'Chapter', key: 'name', width: 42},
    {header: 'Board marks', key: 'marks', width: 12},
    {header: 'Accuracy', key: 'accuracy', width: 10},
    {header: 'Concepts attempted', key: 'attempted', width: 18},
    {header: 'Concepts total', key: 'total', width: 14},
    {header: 'Priority', key: 'priority', width: 10},
  ];
  for (const chapter of analytics.chapters) {
    chapters.addRow({
      name: `${chapter.number} ${chapter.name}`,
      marks: chapter.boardMarks,
      accuracy: pct(chapter.accuracy),
      attempted: chapter.conceptsAttempted,
      total: chapter.conceptsTotal,
      priority: chapter.priority,
    });
  }
  chapters.getRow(1).font = {bold: true};

  // --- Question types -----------------------------------------------------
  const types = book.addWorksheet('Question types');
  types.columns = [
    {header: 'Section', key: 'label', width: 10},
    {header: 'Type', key: 'type', width: 10},
    {header: 'Accuracy', key: 'accuracy', width: 10},
    {header: 'Batch accuracy', key: 'batch', width: 14},
    {header: 'Answers', key: 'attempts', width: 10},
  ];
  for (const type of analytics.types) {
    types.addRow({
      label: type.label,
      type: type.type,
      accuracy: pct(type.accuracy),
      batch: pct(profile.batchTypes.get(type.type) ?? null),
      attempts: type.attempts,
    });
  }
  types.getRow(1).font = {bold: true};

  // --- Tests --------------------------------------------------------------
  const tests = book.addWorksheet('Tests');
  tests.columns = [
    {header: 'Date', key: 'date', width: 22},
    {header: 'Paper', key: 'paper', width: 36},
    {header: 'Kind', key: 'kind', width: 12},
    {header: 'Score', key: 'score', width: 10},
    {header: 'Out of', key: 'total', width: 10},
    {header: 'Batch average', key: 'batch', width: 14},
    {header: 'Warnings', key: 'warnings', width: 10},
  ];
  for (const attempt of analytics.attempts) {
    const batch = profile.batchByPaper.get(attempt.paperId) ?? null;
    tests.addRow({
      date: attempt.at.toISOString(),
      paper: attempt.paperTitle,
      kind: attempt.kind,
      // "Awaiting check" rather than a zero: the paper is not worth nothing,
      // it is waiting for a teacher to read Q7 and Q8.
      score: attempt.manualPending ? 'Awaiting check' : (attempt.scoreTotal ?? ''),
      total: attempt.totalMarks,
      batch: batch === null ? '' : Math.round(batch * 10) / 10,
      warnings: attempt.warnings,
    });
  }
  tests.getRow(1).font = {bold: true};

  const buffer = await book.xlsx.writeBuffer();

  await auditExport(user, 'student-report.xlsx', 'StudentProfile', id);

  return new Response(buffer as ArrayBuffer, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${header.prn}-report.xlsx"`,
      'cache-control': 'no-store',
    },
  });
}
