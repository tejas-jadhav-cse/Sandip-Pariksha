import ExcelJS from 'exceljs';
import Papa from 'papaparse';

/**
 * Reading a spreadsheet or CSV into plain rows of text (spec §13).
 *
 * Every importer in this project starts here, so the file format stops
 * mattering one layer in: a department exports .xlsx from the ERP, a teacher
 * saves .csv from Excel, and both arrive as the same `Table`.
 *
 * Everything comes back as a string. Excel will happily decide that a PRN is a
 * number and that `01` is `1`, or hand back a Date for something typed as
 * text; normalising to text here means the validators below deal with one
 * shape and the rules stay readable.
 */

export interface Table {
  /** Header text exactly as written in the file, in column order. */
  headers: string[];
  /**
   * Data rows, aligned to `headers`. Short rows are padded so
   * `row[i]` always lines up with `headers[i]`.
   */
  rows: string[][];
  /**
   * The file row each data row came from, 1-based and counting the header.
   * The first data row is 2, which is what a person sees in Excel.
   */
  rowNumbers: number[];
}

export type TableFormat = 'csv' | 'xlsx';

export function formatOf(fileName: string): TableFormat | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) return 'xlsx';
  return null;
}

export class UnreadableFileError extends Error {}

export interface ReadTableOptions {
  /**
   * The sheet to read, when the workbook has more than one. Matched without
   * regard to case or surrounding spaces; ignored for a CSV.
   */
  sheet?: string;
}

export async function readTable(
  data: Uint8Array,
  fileName: string,
  options: ReadTableOptions = {},
): Promise<Table> {
  const format = formatOf(fileName);
  if (!format) {
    throw new UnreadableFileError(`${fileName} is not a .csv or .xlsx file`);
  }
  return format === 'csv' ? readCsv(data) : readXlsx(data, options);
}

/**
 * Every sheet of a workbook, keyed by its name (spec §13.2, §13.3).
 *
 * The question bank arrives as eight sheets in one file, and the paper template
 * as nine plus a cover. Calling `readTable` once per sheet would mean unzipping
 * and parsing the same workbook nine times — slow enough to matter on a 2,000
 * question upload, and nine chances for the sheet-picking fallback to pick
 * something different.
 *
 * A CSV has no sheets, so it comes back as a single entry named for the file.
 */
export async function readWorkbook(
  data: Uint8Array,
  fileName: string,
): Promise<Record<string, Table>> {
  const format = formatOf(fileName);
  if (!format) {
    throw new UnreadableFileError(`${fileName} is not a .csv or .xlsx file`);
  }
  if (format === 'csv') return {[fileName]: readCsv(data)};

  const workbook = new ExcelJS.Workbook();
  try {
    const bytes = new ArrayBuffer(data.byteLength);
    new Uint8Array(bytes).set(data);
    await workbook.xlsx.load(bytes);
  } catch (error) {
    throw new UnreadableFileError(
      error instanceof Error ? error.message : 'the workbook could not be opened',
    );
  }

  const sheets: Record<string, Table> = {};
  for (const sheet of workbook.worksheets) {
    sheets[sheet.name] = tableOf(sheet);
  }
  return sheets;
}

function readCsv(data: Uint8Array): Table {
  // A file saved from Excel on a Windows PC may carry a UTF-8 BOM; left in, it
  // becomes part of the first header and that column stops being recognised.
  const text = new TextDecoder('utf-8').decode(data).replace(/^﻿/, '');
  const parsed = Papa.parse<string[]>(text, {skipEmptyLines: 'greedy'});

  const all = parsed.data.filter((row) => Array.isArray(row));
  const headers = (all[0] ?? []).map(cellText);
  const rows: string[][] = [];
  const rowNumbers: number[] = [];

  all.slice(1).forEach((row, index) => {
    rows.push(alignTo(headers.length, row.map(cellText)));
    rowNumbers.push(index + 2);
  });

  return {headers, rows, rowNumbers};
}

async function readXlsx(data: Uint8Array, options: ReadTableOptions): Promise<Table> {
  const workbook = new ExcelJS.Workbook();
  try {
    // ExcelJS declares its loader against an ArrayBuffer, while an upload
    // arrives as a Uint8Array that may be a view onto a larger buffer. Copying
    // the view's own bytes out is both what the types want and what keeps a
    // pooled buffer's neighbours out of the workbook.
    const bytes = new ArrayBuffer(data.byteLength);
    new Uint8Array(bytes).set(data);
    await workbook.xlsx.load(bytes);
  } catch (error) {
    throw new UnreadableFileError(
      error instanceof Error ? error.message : 'the workbook could not be opened',
    );
  }

  const sheet = pickSheet(workbook, options.sheet);
  if (!sheet) throw new UnreadableFileError('the workbook has no sheets');

  return tableOf(sheet);
}

/** One worksheet as a `Table`, header row first. */
function tableOf(sheet: ExcelJS.Worksheet): Table {
  const headers: string[] = [];
  const rows: string[][] = [];
  const rowNumbers: number[] = [];

  sheet.eachRow({includeEmpty: false}, (row, rowNumber) => {
    const values: string[] = [];
    // `row.eachCell` skips empty cells, which would shift every later column
    // left. Reading by index keeps the row aligned with its header.
    const width = Math.max(headers.length, row.cellCount);
    for (let column = 1; column <= width; column += 1) {
      values.push(cellText(row.getCell(column).value));
    }

    if (headers.length === 0) {
      // The first non-empty row is the header, whatever row of the sheet it is.
      headers.push(...trimTrailingBlanks(values));
      return;
    }
    if (values.every((value) => value === '')) return;

    rows.push(alignTo(headers.length, values));
    rowNumbers.push(rowNumber);
  });

  return {headers, rows, rowNumbers};
}

/**
 * Which sheet holds the data (DECISIONS.md D-39).
 *
 * Not simply the first one. Every template this project generates opens with a
 * "Read me" sheet, so a teacher who downloads one, fills it in and uploads it
 * would otherwise have their file read as a one-column page of instructions
 * and be told it has no PRN column.
 *
 * The named sheet wins. Failing that, the first sheet whose header row has at
 * least two filled cells, which a page of prose never does. Failing even that,
 * the first sheet, so an unusual workbook still gets a real error about its
 * columns rather than one about its sheets.
 */
function pickSheet(workbook: ExcelJS.Workbook, wanted?: string): ExcelJS.Worksheet | undefined {
  const sheets = workbook.worksheets;
  if (sheets.length <= 1) return sheets[0];

  if (wanted) {
    const target = wanted.trim().toLowerCase();
    const named = sheets.find((sheet) => sheet.name.trim().toLowerCase() === target);
    if (named) return named;
  }

  const withColumns = sheets.find((sheet) => headerWidthOf(sheet) >= 2);
  return withColumns ?? sheets[0];
}

/** How many filled cells the sheet's first non-empty row has. */
function headerWidthOf(sheet: ExcelJS.Worksheet): number {
  let width = 0;
  let found = false;

  sheet.eachRow({includeEmpty: false}, (row) => {
    if (found) return;
    let filled = 0;
    for (let column = 1; column <= row.cellCount; column += 1) {
      if (cellText(row.getCell(column).value) !== '') filled += 1;
    }
    if (filled === 0) return;
    width = filled;
    found = true;
  });

  return width;
}

/** One cell as text, whatever ExcelJS or Papa handed over. */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return toIsoDate(value);

  if (typeof value === 'object') {
    const cell = value as {text?: unknown; result?: unknown; richText?: {text?: string}[]};
    // A hyperlink cell, a formula cell, and a rich-text cell respectively.
    if (typeof cell.text === 'string') return cell.text.trim();
    if (cell.result !== undefined) return cellText(cell.result);
    if (Array.isArray(cell.richText)) {
      return cell.richText
        .map((part) => part.text ?? '')
        .join('')
        .trim();
    }
  }
  return String(value).trim();
}

/**
 * A date cell as `YYYY-MM-DD`, read in UTC.
 *
 * ExcelJS turns a date cell into a Date at UTC midnight. Formatting it in the
 * server's local zone would move an Indian birthday back a day on a UTC host,
 * which is exactly the kind of quiet corruption nobody notices until a student
 * disputes their record.
 */
function toIsoDate(value: Date): string {
  const year = value.getUTCFullYear().toString().padStart(4, '0');
  const month = (value.getUTCMonth() + 1).toString().padStart(2, '0');
  const day = value.getUTCDate().toString().padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function alignTo(width: number, values: string[]): string[] {
  const row = values.slice(0, width);
  while (row.length < width) row.push('');
  return row;
}

function trimTrailingBlanks(values: string[]): string[] {
  const row = [...values];
  while (row.length > 0 && row[row.length - 1] === '') row.pop();
  return row;
}
