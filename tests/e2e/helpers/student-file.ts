import ExcelJS from 'exceljs';

/**
 * The 20-row student list the import spec uploads, as CSV and as XLSX.
 *
 * Both formats carry exactly the same rows, so a difference in the result is a
 * difference in the reader and nothing else. Two rows are deliberately wrong,
 * in the two ways a department export actually goes wrong: a stream spelled
 * the college's way rather than the board's, and a row with no PRN at all.
 */

export const HEADERS = [
  'PRN*',
  'Full name*',
  'Standard*',
  'Stream*',
  'Division*',
  'Roll number',
  'Academic year*',
  'Batch',
  'Student mobile',
  'Parent/guardian name',
  'Parent mobile',
] as const;

export interface StudentFileRows {
  rows: string[][];
  /** PRNs that should be created — the 18 good rows. */
  goodPrns: string[];
  batchName: string;
}

export function studentFileRows(prefix: string, academicYear = '2026-27'): StudentFileRows {
  const batchName = `${prefix} batch`;
  const rows: string[][] = [];
  const goodPrns: string[] = [];

  for (let index = 0; index < 20; index += 1) {
    const serial = String(index + 1).padStart(3, '0');
    const prn = `${prefix}${serial}`;

    // Row 15 names the stream the way the college says it, which the board
    // does not; row 8 lost its PRN somewhere in the export.
    const isBadStream = index === 14;
    const isMissingPrn = index === 7;

    rows.push([
      isMissingPrn ? '' : prn,
      `Test Student ${serial}`,
      '12',
      isBadStream ? 'Arts' : 'Science',
      'A',
      String(index + 1),
      academicYear,
      batchName,
      '9876500000',
      `Parent ${serial}`,
      '9876511111',
    ]);

    if (!isBadStream && !isMissingPrn) goodPrns.push(prn);
  }

  return {rows, goodPrns, batchName};
}

export function toCsv({rows}: StudentFileRows): Buffer {
  const lines = [HEADERS.join(','), ...rows.map((row) => row.join(','))];
  return Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf8');
}

export async function toXlsx({rows}: StudentFileRows): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Students');
  sheet.addRow([...HEADERS]);
  for (const row of rows) sheet.addRow(row);

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}
