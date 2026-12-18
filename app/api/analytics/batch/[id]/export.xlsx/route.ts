import ExcelJS from 'exceljs';
import {auditExport, userForAction} from '@/lib/http';
import {batchAnalytics} from '@/lib/analytics/batch';

/**
 * A batch's analytics as a workbook (spec §14.4).
 *
 * Three sheets: every student with their average and flags, the spread of
 * marks, and what each paper did. The per-student rows carry the PRN so the
 * file joins to the department's own list.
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
