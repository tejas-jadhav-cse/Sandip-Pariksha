import ExcelJS from 'exceljs';
import {auditExport, userForAction} from '@/lib/http';
import {analysisExportRows} from '@/lib/live/question-analysis';
import {liveQuestionAnalysis, liveReport} from '@/lib/live/report';
import {liveContext} from '@/lib/live/runtime';

/**
 * The exam's results, absentees and flags as one workbook (spec §14.4).
 *
 * Three sheets in one file on purpose: a report with the results but not the
 * absentees invites the exact argument it was meant to settle. Once the exam
 * has ended, two more: how each question went and the spread of marks
 * (spec §14.3) — not before, when half the hall is still writing and the
 * figures would describe whoever happened to hand in first.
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

  const [report, analysis] = await Promise.all([
    liveReport(context),
    context.state === 'ENDED' ? liveQuestionAnalysis(context) : null,
  ]);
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

  if (analysis) {
    const questions = book.addWorksheet('Questions');
    questions.columns = [
      {header: 'Question', key: 'question', width: 10},
      {header: 'Type', key: 'type', width: 8},
      {header: 'OR option', key: 'orGroup', width: 10},
      {header: 'Marks', key: 'marks', width: 8},
      {header: 'Question text', key: 'text', width: 48},
      {header: 'Sat', key: 'sat', width: 8},
      {header: 'Attempted', key: 'attempted', width: 11},
      {header: 'Correct', key: 'correct', width: 9},
      {header: '% correct', key: 'percentCorrect', width: 10},
      {header: 'Average marks', key: 'averageMarks', width: 14},
      {header: 'Checked (Q7/Q8)', key: 'checked', width: 16},
      {header: 'Correct answer', key: 'correctAnswer', width: 28},
      {header: 'Most-chosen wrong answer', key: 'wrongAnswer', width: 28},
      {header: 'Chosen by', key: 'wrongCount', width: 10},
      {header: 'Other wrong answers', key: 'otherWrong', width: 36},
    ];
    for (const row of analysisExportRows(analysis)) {
      // Blank, not zero, where a figure does not apply: Q7 has no "% correct".
      questions.addRow(
        Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value ?? ''])),
      );
    }
    questions.getRow(1).font = {bold: true};
    questions.getColumn('text').alignment = {wrapText: true, vertical: 'top'};

    const spread = book.addWorksheet('Score distribution');
    spread.columns = [
      {header: `Q1–Q6 marks (out of ${analysis.auto.max})`, key: 'autoBand', width: 24},
      {header: 'Papers', key: 'autoCount', width: 10},
      ...(analysis.total
        ? [
            {header: `Total marks (out of ${analysis.total.max})`, key: 'totalBand', width: 24},
            {header: 'Fully checked papers', key: 'totalCount', width: 22},
          ]
        : []),
    ];
    analysis.auto.bands.forEach((band, index) => {
      const total = analysis.total?.bands[index];
      spread.addRow({
        autoBand: `${band.from} to ${band.to}`,
        autoCount: band.count,
        ...(total ? {totalBand: `${total.from} to ${total.to}`, totalCount: total.count} : {}),
      });
    });
    spread.getRow(1).font = {bold: true};
  }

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
