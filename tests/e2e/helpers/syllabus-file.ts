import ExcelJS from 'exceljs';

/**
 * A small Std 11 syllabus file for the import spec (spec §13.1).
 *
 * Std 11 on purpose. Activating a version retires the one it replaces, and
 * every other spec in this suite leans on the seeded Std 12 "2026-27" tree —
 * so a test that activated a Std 12 version would quietly pull the floor out
 * from under the rest of the run. Std 11 has no active version to retire, is
 * not visible to students either way, and still exercises the whole path.
 *
 * Chapters 7 and 8 rather than 1 and 2, because the seed's Std 11 placeholder
 * chapters are numbered 1–4 and a concept code is unique across the database.
 *
 * One row is deliberately wrong, in the way a hand-typed syllabus actually goes
 * wrong: a concept numbered into a topic it does not belong to.
 */

export const HEADERS = [
  'Standard*',
  'Stream*',
  'Chapter no*',
  'Chapter name*',
  'Topic no*',
  'Topic name*',
  'Concept no*',
  'Concept name*',
  'Concept summary',
] as const;

/** Chapters, concepts and bad rows the spec asserts on. */
export const SYLLABUS_COUNTS = {chapters: 2, concepts: 5, errors: 1} as const;

/** The number the stray row claims, which no topic in the file offers. */
export const STRAY_CONCEPT_NO = '8.2.9';

const ROWS: string[][] = [
  [
    '11',
    'XI_COMMON',
    '7',
    'Test Chapter Seven',
    '7.1',
    'First topic',
    '7.1.1',
    'First concept',
    'A short summary of the first concept.',
  ],
  [
    '11',
    'XI_COMMON',
    '7',
    'Test Chapter Seven',
    '7.1',
    'First topic',
    '7.1.2',
    'Second concept',
    '',
  ],
  [
    '11',
    'XI_COMMON',
    '7',
    'Test Chapter Seven',
    '7.2',
    'Second topic',
    '7.2.1',
    'Third concept',
    '',
  ],
  [
    '11',
    'XI_COMMON',
    '8',
    'Test Chapter Eight',
    '8.1',
    'Eighth topic',
    '8.1.1',
    'Fourth concept',
    '',
  ],
  [
    '11',
    'XI_COMMON',
    '8',
    'Test Chapter Eight',
    '8.1',
    'Eighth topic',
    '8.1.2',
    'Fifth concept',
    '',
  ],
  // Numbered into topic 8.2, filed under topic 8.1: the importer should say so
  // and leave the row out rather than invent a topic nobody wrote.
  [
    '11',
    'XI_COMMON',
    '8',
    'Test Chapter Eight',
    '8.1',
    'Eighth topic',
    STRAY_CONCEPT_NO,
    'Stray concept',
    '',
  ],
];

export async function syllabusXlsx(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();

  // A "Read me" sheet first, exactly like the template a super admin downloads,
  // so the upload proves the reader picks the sheet with the columns on it.
  const readMe = workbook.addWorksheet('Read me');
  readMe.addRow(['One row per concept. Fill the Syllabus sheet.']);

  const sheet = workbook.addWorksheet('Syllabus');
  sheet.addRow([...HEADERS]);
  for (const row of ROWS) sheet.addRow(row);

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
