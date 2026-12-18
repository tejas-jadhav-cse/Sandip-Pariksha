import ExcelJS from 'exceljs';
import {auditExport, userForAction} from '@/lib/http';
import {liveReport} from '@/lib/live/report';
import {liveContext} from '@/lib/live/runtime';

/**
 * The exam's results, absentees and flags as one workbook (spec §14.4).
 *
 * Three sheets in one file on purpose: a report with the results but not the
 * absentees invites the exact argument it was meant to settle.
 *
 * A GET, because it is a download a teacher clicks and nothing changes.
 */

export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
): Promise<Response> {
  const {user, refusal} = await userForAction('liveExam.manage');
  if (refusal) return refusal;

  const {id} = await params;
  const context = await liveContext(id);
  if (!context) return Response.json({ok: false, message: 'No such exam'}, {status: 404});

  const report = await liveReport(context);
  const book = new ExcelJS.Workbook();
  book.creator = 'Sandip University Junior College · IT Practice';
  book.created = new Date();

  const results = book.addWorksheet('Results');
  results.columns = [
    {header: 'PRN', key: 'prn', width: 18},
    {header: 'Name', key: 'name', width: 28},
    {header: 'Division', key: 'division', width: 10},
    {header: 'Status', key: 'status', width: 16},
    {header: 'Q1–Q6', key: 'auto', width: 10},
    {header: `Total / ${report.totalMarks}`, key: 'total', width: 14},
    {header: 'Minutes used', key: 'minutes', width: 14},
    {header: 'Warnings', key: 'warnings', width: 10},
    {header: 'Submitted', key: 'submitted', width: 22},
    {header: 'How it ended', key: 'reason', width: 16},
  ];
  for (const row of report.results) {
    results.addRow({
      prn: row.prn,
      name: row.name,
      division: row.division,
      status: row.status,
      auto: row.scoreAuto ?? '',
      // An empty cell, not a zero: the paper is not worth nothing, it is
      // waiting for a teacher to read Q7 and Q8.
      total: row.manualPending ? 'Awaiting check' : (row.scoreTotal ?? ''),
      minutes: row.minutesUsed ?? '',
      warnings: row.warnings,
      submitted: row.submittedAt?.toISOString() ?? '',
      reason: row.submitReason ?? '',
    });
  }
  results.getRow(1).font = {bold: true};

  const absent = book.addWorksheet('Absentees');
  absent.columns = [
    {header: 'PRN', key: 'prn', width: 18},
    {header: 'Name', key: 'name', width: 28},
    {header: 'Division', key: 'division', width: 10},
  ];
  for (const row of report.absentees) absent.addRow(row);
  absent.getRow(1).font = {bold: true};

  const flags = book.addWorksheet('Integrity');
  flags.columns = [
    {header: 'PRN', key: 'prn', width: 18},
    {header: 'Name', key: 'name', width: 28},
    {header: 'What happened', key: 'type', width: 20},
    {header: 'Counted as a warning', key: 'warning', width: 20},
    {header: 'For (seconds)', key: 'duration', width: 14},
    {header: 'At', key: 'at', width: 22},
  ];
  for (const row of report.flags) {
    flags.addRow({
      prn: row.prn,
      name: row.name,
      type: row.type,
      warning: row.countsAsWarning ? 'yes' : 'no',
      duration: row.durationMs ? Math.round(row.durationMs / 1000) : '',
      at: row.at.toISOString(),
    });
  }
  flags.getRow(1).font = {bold: true};

  const buffer = await book.xlsx.writeBuffer();
  const name = `${report.code}-report.xlsx`;

  await auditExport(user, 'live-exam-results.xlsx', 'LiveExam', id);

  return new Response(buffer as ArrayBuffer, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
    },
  });
}
