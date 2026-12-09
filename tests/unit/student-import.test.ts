import ExcelJS from 'exceljs';
import {describe, expect, it} from 'vitest';
import {
  buildStudentImportPreview,
  fieldForHeader,
  normaliseMobile,
  parseDate,
  type ImportContext,
} from '../../lib/importers/students';
import {type Table, formatOf, readTable, UnreadableFileError} from '../../lib/importers/table';
import {STUDENT_TEMPLATE_FILENAME, buildStudentImportTemplate} from '../../lib/templates/students';

/**
 * The department's student list (spec §13.5).
 *
 * The file comes from an ERP nobody here controls, so most of these tests are
 * about surviving it: columns in a different order, under a different name,
 * with extra columns, a BOM, a date Excel turned into a Date, a PRN Excel
 * turned into a number.
 */

const HEADERS = [
  'PRN',
  'Full name',
  'Standard',
  'Stream',
  'Division',
  'Roll number',
  'Academic year',
  'Batch',
  'Gender',
  'Date of birth',
  'Student mobile',
  'Student email',
  'Parent/guardian name',
  'Parent mobile',
  'Password',
];

const GOOD_ROW = [
  '2026SUJC01234',
  'Aarav Patil',
  '12',
  'Science',
  'A',
  '01',
  '2026-27',
  'XII Science A — 2026-27',
  'M',
  '2008-05-14',
  '9876500011',
  'aarav@example.edu',
  'Sunil Patil',
  '9876500012',
  '',
];

function tableOf(rows: string[][], headers: string[] = HEADERS): Table {
  return {headers, rows, rowNumbers: rows.map((_, index) => index + 2)};
}

const CONTEXT: ImportContext = {
  academicYears: ['2026-27'],
  streamCodes: ['SCI', 'COM', 'XI_COMMON'],
  existingPrns: new Set<string>(),
  batchNames: ['XII Science A — 2026-27'],
};

const withContext = (overrides: Partial<ImportContext> = {}): ImportContext => ({
  ...CONTEXT,
  ...overrides,
});

describe('header aliases', () => {
  it('recognises the template headings', () => {
    expect(fieldForHeader('PRN')).toBe('prn');
    expect(fieldForHeader('Full name')).toBe('fullName');
    expect(fieldForHeader('Parent/guardian name')).toBe('parentName');
  });

  it('recognises what a department export is likely to call them', () => {
    expect(fieldForHeader('Student Name')).toBe('fullName');
    expect(fieldForHeader('NAME')).toBe('fullName');
    expect(fieldForHeader('  Roll  No. ')).toBe('rollNo');
    expect(fieldForHeader('Mobile Number')).toBe('mobile');
    expect(fieldForHeader("Father's Name")).toBe('parentName');
    expect(fieldForHeader('E-Mail')).toBe('email');
    expect(fieldForHeader('Div')).toBe('division');
  });

  it('returns null for a column nobody taught it', () => {
    expect(fieldForHeader('Caste category')).toBeNull();
    expect(fieldForHeader('')).toBeNull();
  });
});

describe('a clean file', () => {
  it('reads every field', () => {
    const preview = buildStudentImportPreview(tableOf([GOOD_ROW]), CONTEXT);

    expect(preview.errors).toEqual([]);
    expect(preview.ready).toHaveLength(1);

    const row = preview.ready[0]!;
    expect(row).toMatchObject({
      rowNumber: 2,
      prn: '2026SUJC01234',
      fullName: 'Aarav Patil',
      standard: 12,
      streamCode: 'SCI',
      division: 'A',
      rollNo: '01',
      academicYear: '2026-27',
      gender: 'M',
      mobile: '9876500011',
      email: 'aarav@example.edu',
      parentName: 'Sunil Patil',
      parentMobile: '9876500012',
      password: null,
    });
    expect(row.dob?.toISOString()).toBe('2008-05-14T00:00:00.000Z');
  });

  it('does not care what order the columns are in', () => {
    const headers = ['Division', 'Full name', 'Academic year', 'Stream', 'Standard', 'PRN'];
    const table = tableOf(
      [['B', 'Isha Kulkarni', '2026-27', 'Commerce', '12', '2026SUJC02234']],
      headers,
    );

    const preview = buildStudentImportPreview(table, CONTEXT);
    expect(preview.errors).toEqual([]);
    expect(preview.ready[0]).toMatchObject({
      prn: '2026SUJC02234',
      fullName: 'Isha Kulkarni',
      streamCode: 'COM',
      division: 'B',
    });
  });

  it('keeps columns it does not know, rather than dropping them', () => {
    const headers = [...HEADERS, 'Caste category', 'Hostel'];
    const table = tableOf([[...GOOD_ROW, 'OPEN', 'Day scholar']], headers);

    const preview = buildStudentImportPreview(table, CONTEXT);
    expect(preview.unknownColumns).toEqual(['Caste category', 'Hostel']);
    expect(preview.ready[0]?.extra).toEqual({'Caste category': 'OPEN', Hostel: 'Day scholar'});
  });

  it('counts batches that do not exist yet', () => {
    const row = [...GOOD_ROW];
    row[7] = 'XII Science C — 2026-27';
    const preview = buildStudentImportPreview(tableOf([row]), CONTEXT);

    expect(preview.newBatches).toEqual(['XII Science C — 2026-27']);
  });

  it('separates PRNs that are already in the system', () => {
    const context = withContext({existingPrns: new Set(['2026SUJC01234'])});
    const preview = buildStudentImportPreview(tableOf([GOOD_ROW]), context);

    expect(preview.ready).toEqual([]);
    expect(preview.existing).toHaveLength(1);
    expect(preview.errors).toEqual([]);
  });
});

describe('a file with problems', () => {
  const problemsFor = (row: string[]): string[] => {
    const preview = buildStudentImportPreview(tableOf([row]), CONTEXT);
    return preview.errors[0]?.problems ?? [];
  };

  const rowWith = (index: number, value: string): string[] => {
    const row = [...GOOD_ROW];
    row[index] = value;
    return row;
  };

  it('names a missing required field', () => {
    expect(problemsFor(rowWith(0, ''))).toContain('PRN is missing');
    expect(problemsFor(rowWith(1, ''))).toContain('Full name is missing');
    expect(problemsFor(rowWith(4, ''))).toContain('Division is missing');
  });

  it('leaves optional fields alone when they are blank', () => {
    const row = [...GOOD_ROW];
    for (const index of [5, 7, 8, 9, 10, 11, 12, 13, 14]) row[index] = '';
    const preview = buildStudentImportPreview(tableOf([row]), CONTEXT);

    expect(preview.errors).toEqual([]);
    expect(preview.ready[0]).toMatchObject({rollNo: null, dob: null, mobile: null, batch: null});
  });

  it('refuses a stream it cannot place, and says what to use', () => {
    expect(problemsFor(rowWith(3, 'Arts'))).toContain(
      'Stream is “Arts”; use Science, Commerce or Common',
    );
  });

  it('accepts the short forms a department actually types', () => {
    for (const [written, code] of [
      ['Sci', 'SCI'],
      ['SCIENCE', 'SCI'],
      ['Com', 'COM'],
      ['commerce', 'COM'],
    ] as const) {
      const preview = buildStudentImportPreview(tableOf([rowWith(3, written)]), CONTEXT);
      expect(preview.errors, written).toEqual([]);
      expect(preview.ready[0]?.streamCode).toBe(code);
    }
  });

  it('holds the line on which standard has which stream', () => {
    const eleventhScience = [...GOOD_ROW];
    eleventhScience[2] = '11';
    expect(problemsFor(eleventhScience)).toContain('Standard 11 has one common stream; use Common');

    const twelfthCommon = rowWith(3, 'Common');
    expect(problemsFor(twelfthCommon)).toContain(
      'Standard 12 has no Common stream; use Science or Commerce',
    );
  });

  it('refuses a standard that is not 11 or 12', () => {
    expect(problemsFor(rowWith(2, '10'))).toContain('Standard is “10”; use 11 or 12');
  });

  it('refuses an academic year nobody has created', () => {
    expect(problemsFor(rowWith(6, '2027-28'))).toContain(
      'Academic year “2027-28” does not exist yet',
    );
  });

  it('points at the earlier row when a PRN repeats', () => {
    const preview = buildStudentImportPreview(tableOf([GOOD_ROW, [...GOOD_ROW]]), CONTEXT);

    expect(preview.ready).toHaveLength(1);
    expect(preview.errors).toHaveLength(1);
    expect(preview.errors[0]).toMatchObject({rowNumber: 3, problems: ['Same PRN as row 2']});
  });

  it('counts the digits of a wrong mobile, because that is the clue', () => {
    expect(problemsFor(rowWith(13, '987650001'))).toContain('Parent mobile has 9 digits');
    expect(problemsFor(rowWith(10, '98765000112'))).toContain('Student mobile has 11 digits');
  });

  it('accepts a mobile with the decorations a spreadsheet collects', () => {
    for (const written of ['+91 98765 00011', '098765-00011', '(91)9876500011']) {
      const preview = buildStudentImportPreview(tableOf([rowWith(10, written)]), CONTEXT);
      expect(preview.errors, written).toEqual([]);
      expect(preview.ready[0]?.mobile).toBe('9876500011');
    }
  });

  it('refuses a date that is not on the calendar', () => {
    expect(problemsFor(rowWith(9, '31-02-2008'))).toContain(
      'Date of birth is “31-02-2008”; use YYYY-MM-DD or DD-MM-YYYY',
    );
  });

  it('refuses a password the person could not sign in with', () => {
    expect(problemsFor(rowWith(14, 'abc'))).toContain('Password is shorter than 8 characters');
  });

  it('refuses an email that is not one', () => {
    expect(problemsFor(rowWith(11, 'aarav.example.edu'))).toContain(
      'Student email “aarav.example.edu” does not look like an email address',
    );
  });

  it('says a required column is missing once, not on every row', () => {
    const headers = HEADERS.filter((header) => header !== 'PRN');
    const rows = Array.from({length: 50}, () => GOOD_ROW.slice(1));

    const preview = buildStudentImportPreview(tableOf(rows, headers), CONTEXT);
    expect(preview.missingColumns).toEqual(['prn']);
    expect(preview.errors).toEqual([]);
    expect(preview.ready).toEqual([]);
    expect(preview.totalRows).toBe(50);
  });

  it('reports every problem on a row, not just the first', () => {
    const row = [...GOOD_ROW];
    row[0] = '';
    row[3] = 'Arts';
    row[13] = '12345';

    const problems = problemsFor(row);
    expect(problems).toHaveLength(3);
  });
});

describe('the twenty-row file the end-to-end test uses', () => {
  it('lets eighteen through and stops two', () => {
    const rows = Array.from({length: 20}, (_, index) => {
      const row = [...GOOD_ROW];
      row[0] = `2026SUJC1${String(index).padStart(4, '0')}`;
      row[1] = `Student ${index + 1}`;
      row[5] = String(index + 1);
      return row;
    });
    rows[6]![0] = ''; // no PRN
    rows[13]![3] = 'Arts'; // a stream that does not exist

    const preview = buildStudentImportPreview(tableOf(rows), CONTEXT);
    expect(preview.totalRows).toBe(20);
    expect(preview.ready).toHaveLength(18);
    expect(preview.errors).toHaveLength(2);
    expect(preview.errors.map((error) => error.rowNumber)).toEqual([8, 15]);
  });
});

describe('reading the file itself', () => {
  it('knows which formats it can open', () => {
    expect(formatOf('class.csv')).toBe('csv');
    expect(formatOf('CLASS.XLSX')).toBe('xlsx');
    expect(formatOf('class.pdf')).toBeNull();
  });

  it('refuses a format it cannot open, by name', async () => {
    await expect(readTable(new Uint8Array(), 'list.pdf')).rejects.toBeInstanceOf(
      UnreadableFileError,
    );
  });

  it('reads a CSV, including one saved by Excel with a BOM', async () => {
    const csv = `\u{feff}PRN,Full name,Standard,Stream,Division,Academic year\n2026SUJC01234,Aarav Patil,12,Science,A,2026-27\n`;
    const table = await readTable(new TextEncoder().encode(csv), 'class.csv');

    expect(table.headers[0]).toBe('PRN');
    expect(table.rows).toHaveLength(1);
    expect(table.rowNumbers).toEqual([2]);

    const preview = buildStudentImportPreview(table, CONTEXT);
    expect(preview.errors).toEqual([]);
    expect(preview.ready[0]?.prn).toBe('2026SUJC01234');
  });

  it('reads an xlsx, including a date cell and a numeric roll number', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Students');
    sheet.addRow([
      'PRN',
      'Full name',
      'Standard',
      'Stream',
      'Division',
      'Academic year',
      'Roll number',
      'Date of birth',
    ]);
    sheet.addRow([
      '2026SUJC01234',
      'Aarav Patil',
      12,
      'Science',
      'A',
      '2026-27',
      7,
      new Date(Date.UTC(2008, 4, 14)),
    ]);

    const buffer = await workbook.xlsx.writeBuffer();
    const table = await readTable(new Uint8Array(buffer), 'class.xlsx');
    const preview = buildStudentImportPreview(table, CONTEXT);

    expect(preview.errors).toEqual([]);
    expect(preview.ready[0]).toMatchObject({standard: 12, rollNo: '7'});
    expect(preview.ready[0]?.dob?.toISOString()).toBe('2008-05-14T00:00:00.000Z');
  });

  it('keeps a short row lined up with its headers', async () => {
    const csv =
      'PRN,Full name,Standard,Stream,Division,Academic year,Gender\n2026SUJC01234,Aarav Patil,12,Science,A,2026-27\n';
    const table = await readTable(new TextEncoder().encode(csv), 'class.csv');

    expect(table.rows[0]).toHaveLength(7);
    expect(buildStudentImportPreview(table, CONTEXT).errors).toEqual([]);
  });

  /**
   * Our own templates open with a "Read me" sheet, so "the first worksheet" is
   * the wrong answer: a teacher who downloads the template, fills it in and
   * uploads it was told the file had no PRN column.
   */
  it('reads the data sheet, not the instructions in front of it', async () => {
    const workbook = new ExcelJS.Workbook();
    const readMe = workbook.addWorksheet('Read me');
    readMe.addRow(['Student import — how to fill this in']);
    readMe.addRow(['• One row per student. Keep the heading row.']);

    const sheet = workbook.addWorksheet('Students');
    sheet.addRow(['PRN', 'Full name', 'Standard', 'Stream', 'Division', 'Academic year']);
    sheet.addRow(['2026SUJC01234', 'Aarav Patil', 12, 'Science', 'A', '2026-27']);

    const buffer = await workbook.xlsx.writeBuffer();

    // By name, which is what the importer asks for …
    const named = await readTable(new Uint8Array(buffer), 'class.xlsx', {sheet: 'Students'});
    expect(named.headers[0]).toBe('PRN');

    // … and without a name, because a department's own export may call its
    // sheet anything at all. One filled column is prose, not a table.
    const guessed = await readTable(new Uint8Array(buffer), 'class.xlsx');
    expect(guessed.headers[0]).toBe('PRN');
    expect(buildStudentImportPreview(guessed, CONTEXT).errors).toEqual([]);
  });

  it('round-trips the template a teacher actually downloads', async () => {
    const bytes = await buildStudentImportTemplate();
    const table = await readTable(bytes, STUDENT_TEMPLATE_FILENAME, {sheet: 'Students'});
    const preview = buildStudentImportPreview(table, CONTEXT);

    expect(preview.missingColumns).toEqual([]);
    expect(preview.errors).toEqual([]);
    // The one example row, which is a complete student.
    expect(preview.ready).toHaveLength(1);
  });
});

describe('the small pure helpers', () => {
  it('normalises a mobile or refuses it', () => {
    expect(normaliseMobile('9876500011')).toBe('9876500011');
    expect(normaliseMobile('+91 9876500011')).toBe('9876500011');
    expect(normaliseMobile('09876500011')).toBe('9876500011');
    expect(normaliseMobile('98765')).toBeNull();
    expect(normaliseMobile('')).toBeNull();
  });

  it('reads both date orders, and refuses the rest', () => {
    expect(parseDate('2008-05-14')?.toISOString()).toBe('2008-05-14T00:00:00.000Z');
    expect(parseDate('14-05-2008')?.toISOString()).toBe('2008-05-14T00:00:00.000Z');
    expect(parseDate('14/05/2008')?.toISOString()).toBe('2008-05-14T00:00:00.000Z');
    expect(parseDate('31-02-2008')).toBeNull();
    expect(parseDate('2008-13-01')).toBeNull();
    expect(parseDate('14 May 2008')).toBeNull();
    expect(parseDate('')).toBeNull();
  });
});
