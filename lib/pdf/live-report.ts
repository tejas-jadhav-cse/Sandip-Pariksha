import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';
import {
  type QuestionAnalysis,
  type ScoreDistribution,
  analysisExportRows,
} from '../live/question-analysis';
import type {LiveReport} from '../live/report';

/**
 * The exam report as a sheet a teacher can sign and file (spec §14.4).
 *
 * Deliberately plain: three tables, one per question a teacher gets asked
 * afterwards — what did they score, who was not there, what happened — and,
 * once the exam has ended, a fourth: how each question went (spec §14.3).
 * A PDF is what ends up in a file; the workbook is what gets sorted and
 * filtered, and carries the question texts and every wrong answer in full.
 */

const A4 = {width: 595.28, height: 841.89};
const MARGIN = 40;
const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.45, 0.45, 0.45);
const RULE = rgb(0.85, 0.85, 0.85);

/** pdf-lib's standard fonts are WinAnsi: anything else must not reach them. */
function printable(value: string): string {
  return value.replace(/[^\u0000-ÿ]/g, '?');
}

export async function buildLiveReportPdf(
  report: LiveReport,
  collegeName: string,
  analysis: QuestionAnalysis | null = null,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${report.title} — exam report`);
  pdf.setCreator(collegeName);

  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);

  let page = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;

  const newPage = () => {
    page = pdf.addPage([A4.width, A4.height]);
    y = A4.height - MARGIN;
  };

  const room = (needed: number) => {
    if (y - needed < MARGIN) newPage();
  };

  const text = (value: string, x: number, size: number, font = body, colour = INK) => {
    page.drawText(printable(value), {x, y, size, font, color: colour});
  };

  const rule = () => {
    page.drawLine({
      start: {x: MARGIN, y: y + 4},
      end: {x: A4.width - MARGIN, y: y + 4},
      thickness: 0.6,
      color: RULE,
    });
  };

  // --- Cover -------------------------------------------------------------
  text(collegeName, MARGIN, 11, bold);
  y -= 18;
  text(`${report.title} · ${report.code}`, MARGIN, 15, bold);
  y -= 16;
  text(
    `${report.paperTitle} · ${report.totalMarks} marks · ` +
      `${report.startedAt ? report.startedAt.toLocaleString() : 'not started'} to ` +
      `${report.endedAt ? report.endedAt.toLocaleString() : '—'}`,
    MARGIN,
    9,
    body,
    MUTED,
  );
  y -= 26;

  // --- Results -----------------------------------------------------------
  const section = (title: string, count: number) => {
    room(60);
    text(`${title} (${count})`, MARGIN, 11, bold);
    y -= 16;
  };

  section('Results', report.results.length);
  const resultCols = [
    {label: 'PRN', x: MARGIN, font: mono},
    {label: 'Name', x: MARGIN + 110, font: body},
    {label: 'Q1-Q6', x: MARGIN + 270, font: body},
    {label: 'Total', x: MARGIN + 320, font: body},
    {label: 'Min', x: MARGIN + 390, font: body},
    {label: 'Warn', x: MARGIN + 430, font: body},
    {label: 'Ended', x: MARGIN + 470, font: body},
  ];
  for (const column of resultCols) text(column.label, column.x, 8, body, MUTED);
  y -= 4;
  rule();
  y -= 12;

  for (const row of report.results) {
    room(16);
    text(row.prn, resultCols[0]!.x, 8, mono);
    text(row.name.slice(0, 26), resultCols[1]!.x, 8);
    text(String(row.scoreAuto ?? '-'), resultCols[2]!.x, 8);
    text(row.manualPending ? 'pending' : String(row.scoreTotal ?? '-'), resultCols[3]!.x, 8);
    text(String(row.minutesUsed ?? '-'), resultCols[4]!.x, 8);
    text(String(row.warnings), resultCols[5]!.x, 8);
    text((row.submitReason ?? '-').slice(0, 12), resultCols[6]!.x, 8);
    y -= 14;
  }

  // --- Absentees ---------------------------------------------------------
  y -= 12;
  section('Absent', report.absentees.length);
  if (report.absentees.length === 0) {
    text('Nobody was absent.', MARGIN, 8, body, MUTED);
    y -= 14;
  }
  for (const row of report.absentees) {
    room(16);
    text(row.prn, MARGIN, 8, mono);
    text(`${row.name} · ${row.division}`, MARGIN + 110, 8);
    y -= 14;
  }

  // --- Integrity ---------------------------------------------------------
  y -= 12;
  section('Integrity', report.flags.length);
  if (report.flags.length === 0) {
    text('Nothing was recorded.', MARGIN, 8, body, MUTED);
    y -= 14;
  }
  for (const row of report.flags) {
    room(16);
    text(row.prn, MARGIN, 8, mono);
    text(row.name.slice(0, 22), MARGIN + 110, 8);
    text(row.type, MARGIN + 250, 8);
    text(row.countsAsWarning ? 'warning' : 'noted', MARGIN + 370, 8, body, MUTED);
    text(row.at.toLocaleTimeString(), MARGIN + 440, 8, body, MUTED);
    y -= 14;
  }

  // --- Questions ---------------------------------------------------------
  if (analysis) {
    y -= 12;
    section('Questions', analysis.questions.length);
    text(spreadLine('Q1-Q6', analysis.auto), MARGIN, 8, body, MUTED);
    y -= 12;
    if (analysis.total) {
      text(spreadLine('Total, fully checked papers', analysis.total), MARGIN, 8, body, MUTED);
      y -= 12;
    }
    y -= 6;

    const questionCols = [
      {label: 'Q', x: MARGIN},
      {label: 'Type', x: MARGIN + 45},
      {label: 'Marks', x: MARGIN + 95},
      {label: 'Attempted', x: MARGIN + 130},
      {label: '% correct', x: MARGIN + 185},
      {label: 'Average', x: MARGIN + 235},
      {label: 'Most-chosen wrong answer (students)', x: MARGIN + 280},
    ];
    const header = () => {
      for (const column of questionCols) text(column.label, column.x, 8, body, MUTED);
      y -= 4;
      rule();
      y -= 12;
    };
    header();

    for (const row of analysisExportRows(analysis)) {
      if (y - 16 < MARGIN) {
        newPage();
        header();
      }
      text(row.question, questionCols[0]!.x, 8, bold);
      text(row.type, questionCols[1]!.x, 8, mono);
      text(String(row.marks), questionCols[2]!.x, 8);
      text(`${row.attempted} / ${row.sat}`, questionCols[3]!.x, 8);
      text(row.percentCorrect === null ? '-' : `${row.percentCorrect}%`, questionCols[4]!.x, 8);
      text(row.averageMarks === null ? '-' : String(row.averageMarks), questionCols[5]!.x, 8);
      const last =
        row.checked !== null
          ? `checked ${row.checked}`
          : row.wrongAnswer === null
            ? '-'
            : `${clip(row.wrongAnswer, 44)} (${row.wrongCount})`;
      text(last, questionCols[6]!.x, 8, body, row.checked !== null ? MUTED : INK);
      y -= 14;
    }
  }

  return pdf.save();
}

function spreadLine(title: string, spread: ScoreDistribution): string {
  if (spread.average === null) return `${title}: no paper yet.`;
  const average = Math.round(spread.average * 10) / 10;
  return `${title}: average ${average} / ${spread.max} over ${spread.scored} paper${
    spread.scored === 1 ? '' : 's'
  }.`;
}

function clip(value: string, length: number): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length - 3)}...` : flat;
}
