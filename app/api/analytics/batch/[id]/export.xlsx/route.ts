import ExcelJS from 'exceljs';
import {auditExport, userForAction} from '@/lib/http';
import {batchAnalytics} from '@/lib/analytics/batch';
import {percentOf} from '@/lib/analytics/batch-matrix';

/**
 * A batch's analytics as a workbook (spec §14.4).
 *
 * Every student with their average and flags, the spread of marks, what each
 * paper did, every student's chapters (the heat-map) and who came to each
 * live exam. The per-student rows carry the PRN so the file joins to the
 * department's own list.
 */

export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
): Promise<Response> {
  const {user, refusal} = await userForAction('analytics.viewAll');
  if (refusal) return refusal;

  const {id} = await params;
  const data = await batchAnalytics(id);
  if (!data.batch) return Response.json({ok: false, message: 'No such batch'}, {status: 404});

  const book = new ExcelJS.Workbook();
  book.creator = 'Sandip University Junior College · IT Practice';
  book.created = new Date();

  const students = book.addWorksheet('Students');
  students.columns = [
    {header: 'PRN', key: 'prn', width: 18},
    {header: 'Name', key: 'name', width: 28},
    {header: 'Division', key: 'division', width: 10},
    {header: 'Papers sat', key: 'attempts', width: 12},
    {header: 'Average %', key: 'average', width: 12},
    {header: 'Integrity flags', key: 'flags', width: 14},
    {header: 'Last signed in', key: 'last', width: 22},
  ];
  for (const student of data.students) {
    students.addRow({
      prn: student.prn,
      name: student.fullName,
      division: student.division,
      attempts: student.attempts,
      average: student.average === null ? '' : Math.round(student.average * 100),
      flags: student.flags,
      last: student.lastActiveAt?.toISOString() ?? '',
    });
  }
  students.getRow(1).font = {bold: true};

  const spread = book.addWorksheet('Distribution');
  spread.columns = [
    {header: 'Band', key: 'band', width: 12},
    {header: 'Students', key: 'count', width: 12},
  ];
  for (const band of data.distribution) {
    spread.addRow({band: `${band.label}–${Number(band.label) + 9}%`, count: band.count});
  }
  spread.getRow(1).font = {bold: true};

  const papers = book.addWorksheet('Papers');
  papers.columns = [
    {header: 'Paper', key: 'title', width: 36},
    {header: 'Kind', key: 'kind', width: 12},
    {header: 'Sat', key: 'sat', width: 8},
    {header: 'Average', key: 'average', width: 10},
    {header: 'Out of', key: 'total', width: 10},
  ];
  for (const paper of data.papers) {
    papers.addRow({
      title: paper.title,
      kind: paper.kind,
      sat: paper.sat,
      average: paper.average === null ? '' : Math.round(paper.average * 10) / 10,
      total: paper.totalMarks,
    });
  }
  papers.getRow(1).font = {bold: true};

  // The chapter × student heat-map as numbers: a percentage where the
  // student has answered something in the chapter, blank where they have
  // not (not tried is not 0%). The batch average is the last row.
  if (data.matrix) {
    const matrix = data.matrix;
    const chapters = book.addWorksheet('Chapters');
    chapters.columns = [
      {header: 'PRN', key: 'prn', width: 18},
      {header: 'Name', key: 'name', width: 28},
      ...matrix.chapters.map((chapter) => ({
        header: `Ch ${chapter.number} ${chapter.name} %`,
        key: chapter.code,
        width: 16,
      })),
      {header: 'Overall %', key: 'overall', width: 12},
      {header: 'Answers', key: 'answers', width: 10},
    ];
    const percent = (accuracy: number | null) => (accuracy === null ? '' : percentOf(accuracy));
    for (const row of matrix.rows) {
      chapters.addRow({
        prn: row.prn,
        name: row.fullName,
        ...Object.fromEntries(
          matrix.chapters.map((chapter, index) => [
            chapter.code,
            percent(row.cells[index]!.accuracy),
          ]),
        ),
        overall: percent(row.overall.accuracy),
        answers: row.overall.attempts,
      });
    }
    chapters.addRow({
      prn: '',
      name: 'Batch average',
      ...Object.fromEntries(
        matrix.chapters.map((chapter, index) => [
          chapter.code,
          percent(matrix.averages[index]!.accuracy),
        ]),
      ),
      overall: percent(matrix.overallAverage.accuracy),
      answers: '',
    }).font = {bold: true};
    chapters.getRow(1).font = {bold: true};
  }

  const live = book.addWorksheet('Live exams');
  live.columns = [
    {header: 'Exam', key: 'title', width: 36},
    {header: 'Code', key: 'code', width: 12},
    {header: 'Started', key: 'at', width: 22},
    {header: 'Allowed', key: 'allowed', width: 10},
    {header: 'Present', key: 'present', width: 10},
    {header: 'Absent', key: 'absent', width: 10},
    {header: 'Average Q1–Q6', key: 'average', width: 14},
    {header: 'Q1–Q6 out of', key: 'outOf', width: 12},
  ];
  for (const exam of data.live) {
    live.addRow({
      title: exam.title,
      code: exam.code,
      at: exam.at.toISOString(),
      allowed: exam.allowed,
      present: exam.present,
      absent: exam.absent,
      average: exam.averageAuto === null ? '' : Math.round(exam.averageAuto * 10) / 10,
      outOf: exam.autoMarks,
    });
  }
  live.getRow(1).font = {bold: true};

  const buffer = await book.xlsx.writeBuffer();

  await auditExport(user, 'batch-analytics.xlsx', 'Batch', id);

  return new Response(buffer as ArrayBuffer, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${data.batch.name.replace(/[^\w.-]+/g, '-')}-analytics.xlsx"`,
      'cache-control': 'no-store',
    },
  });
}
