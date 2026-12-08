import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';

/**
 * Login slips and credential lists (spec §13.6).
 *
 * This is the one and only moment a password is readable. It is never stored
 * in the clear, so a slip cannot be reprinted — reprinting means resetting the
 * password and printing the new one. Everything here therefore takes the
 * passwords as an argument and keeps nothing.
 *
 * A4, eight slips to a page in two columns of four, with a dashed border to
 * cut along. The layout numbers are points (72 to the inch), which is what
 * pdf-lib works in.
 */

export interface SlipStudent {
  prn: string;
  fullName: string;
  /** "12 Sci A" — what a student recognises as their class. */
  className: string;
  password: string;
}

export interface SlipBranding {
  /** "Sandip University JC" */
  collegeName: string;
  /** "IT Practice" */
  appName: string;
  /** Where to sign in. */
  website: string;
}

const A4 = {width: 595.28, height: 841.89};
const MARGIN = 28;
const COLUMNS = 2;
const ROWS = 4;
export const SLIPS_PER_PAGE = COLUMNS * ROWS;

const INK = rgb(0, 0, 0);
const MUTED = rgb(0.4, 0.4, 0.4);
const CUT_LINE = rgb(0.6, 0.6, 0.6);

const NOTE = 'Change your password after first sign-in. Keep this slip private.';

/**
 * pdf-lib's standard fonts can only encode Latin-1, and throw on anything
 * else. A Devanagari name in the ERP export would otherwise take down the
 * whole print job, so unencodable characters are replaced rather than thrown
 * on. Embedding a Unicode font is in TODO.md.
 */
function printable(text: string): string {
  return [...text.normalize('NFC')]
    .map((character) => (character.charCodeAt(0) <= 0xff ? character : '?'))
    .join('');
}

/** Cuts a string down until it fits, with an ellipsis if anything was lost. */
function fit(
  text: string,
  font: {widthOfTextAtSize(t: string, s: number): number},
  size: number,
  max: number,
): string {
  const clean = printable(text);
  if (font.widthOfTextAtSize(clean, size) <= max) return clean;

  let cut = clean;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}…`, size) > max) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

export async function buildLoginSlipsPdf(
  students: readonly SlipStudent[],
  branding: SlipBranding,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${branding.appName} — login slips`);
  pdf.setCreator(branding.collegeName);

  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);

  const slipWidth = (A4.width - MARGIN * 2) / COLUMNS;
  const slipHeight = (A4.height - MARGIN * 2) / ROWS;

  // An empty selection still produces a valid one-page PDF rather than a file
  // the browser refuses to open.
  const pageCount = Math.max(1, Math.ceil(students.length / SLIPS_PER_PAGE));

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const page = pdf.addPage([A4.width, A4.height]);
    const onThisPage = students.slice(pageIndex * SLIPS_PER_PAGE, (pageIndex + 1) * SLIPS_PER_PAGE);

    onThisPage.forEach((student, index) => {
      const column = index % COLUMNS;
      const row = Math.floor(index / COLUMNS);
      const left = MARGIN + column * slipWidth;
      // pdf-lib measures from the bottom; slips are filled from the top down.
      const bottom = A4.height - MARGIN - (row + 1) * slipHeight;

      page.drawRectangle({
        x: left,
        y: bottom,
        width: slipWidth,
        height: slipHeight,
        borderColor: CUT_LINE,
        borderWidth: 0.75,
        borderDashArray: [3, 3],
      });

      const padding = 14;
      const x = left + padding;
      const inner = slipWidth - padding * 2;
      let y = bottom + slipHeight - padding - 9;

      page.drawText(fit(`${branding.collegeName} · ${branding.appName}`, bold, 9, inner), {
        x,
        y,
        size: 9,
        font: bold,
        color: INK,
      });

      y -= 20;
      page.drawText(fit(`${student.fullName} · ${student.className}`, bold, 11, inner), {
        x,
        y,
        size: 11,
        font: bold,
        color: INK,
      });

      const labelWidth = 58;
      const line = (label: string, value: string, valueFont: typeof mono | typeof body): void => {
        y -= 17;
        page.drawText(label, {x, y, size: 8.5, font: body, color: MUTED});
        page.drawText(fit(value, valueFont, 10, inner - labelWidth), {
          x: x + labelWidth,
          y: y - 0.5,
          size: 10,
          font: valueFont,
          color: INK,
        });
      };

      line('Login ID', student.prn, mono);
      line('Password', student.password, mono);
      line('Website', branding.website, body);

      y -= 20;
      for (const noteLine of wrap(NOTE, body, 7.5, inner)) {
        page.drawText(noteLine, {x, y, size: 7.5, font: body, color: MUTED});
        y -= 10;
      }
    });
  }

  return pdf.save();
}

/** Greedy wrap, because a slip is narrow and the note must not run off it. */
function wrap(
  text: string,
  font: {widthOfTextAtSize(t: string, s: number): number},
  size: number,
  max: number,
): string[] {
  const words = printable(text).split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (font.widthOfTextAtSize(candidate, size) <= max) {
      current = candidate;
    } else {
      if (current !== '') lines.push(current);
      current = word;
    }
  }
  if (current !== '') lines.push(current);
  return lines;
}

// ---------------------------------------------------------------------------
// Credential list
// ---------------------------------------------------------------------------

export interface CredentialListStudent extends SlipStudent {
  division: string;
}

/**
 * One row per student (spec §13.6), for a teacher who would rather tick names
 * off a list than cut up slips.
 */
export async function buildCredentialListPdf(
  students: readonly CredentialListStudent[],
  branding: SlipBranding,
  heading: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${branding.appName} — ${heading}`);
  pdf.setCreator(branding.collegeName);

  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);

  const columns = [
    {label: 'PRN', width: 120, font: mono},
    {label: 'Name', width: 200, font: body},
    {label: 'Division', width: 70, font: body},
    {label: 'Password', width: 120, font: mono},
  ];

  const rowHeight = 18;
  const top = A4.height - MARGIN;
  let page = pdf.addPage([A4.width, A4.height]);
  let y = top;

  const header = (): void => {
    page.drawText(printable(`${branding.collegeName} · ${branding.appName} — ${heading}`), {
      x: MARGIN,
      y: y - 12,
      size: 11,
      font: bold,
      color: INK,
    });
    y -= 34;

    let x = MARGIN;
    for (const column of columns) {
      page.drawText(column.label, {x, y, size: 8.5, font: body, color: MUTED});
      x += column.width;
    }
    y -= 6;
    page.drawLine({
      start: {x: MARGIN, y},
      end: {x: A4.width - MARGIN, y},
      thickness: 0.75,
      color: CUT_LINE,
    });
    y -= rowHeight;
  };

  header();

  for (const student of students) {
    if (y < MARGIN + rowHeight) {
      page = pdf.addPage([A4.width, A4.height]);
      y = top;
      header();
    }

    const cells = [student.prn, student.fullName, student.division, student.password];
    let x = MARGIN;
    cells.forEach((cell, index) => {
      const column = columns[index]!;
      page.drawText(fit(cell, column.font, 10, column.width - 8), {
        x,
        y,
        size: 10,
        font: column.font,
        color: INK,
      });
      x += column.width;
    });
    y -= rowHeight;
  }

  return pdf.save();
}
