import ExcelJS from 'exceljs';

/**
 * The student import template faculty download (spec §13.5).
 *
 * Built in code rather than kept as a binary in the repository so the headings
 * can never drift from the aliases the importer answers to: both sides come
 * from this project, and a change here is a change a reviewer can read.
 *
 * Every heading below normalises to an alias in `lib/importers/students.ts`.
 * The asterisks are for the teacher, not the parser — `normaliseHeader` drops
 * them along with every other punctuation mark.
 */

export const STUDENT_TEMPLATE_FILENAME = 'student-import-template.xlsx';

const TEMPLATE_EPOCH = new Date('2026-01-01T00:00:00.000Z');

interface Column {
  header: string;
  width: number;
  note: string;
  example: string;
}

const COLUMNS: readonly Column[] = [
  {
    header: 'PRN*',
    width: 18,
    note: 'The permanent registration number. This becomes the student’s login ID.',
    example: '2026SUJC01234',
  },
  {
    header: 'Full name*',
    width: 26,
    note: 'As it should appear on the login slip.',
    example: 'Patil Aarav Sunil',
  },
  {header: 'Standard*', width: 11, note: '11 or 12.', example: '12'},
  {
    header: 'Stream*',
    width: 14,
    note: 'Science, Commerce or Common. Std 11 is Common.',
    example: 'Science',
  },
  {header: 'Division*', width: 11, note: 'A, B, C …', example: 'A'},
  {header: 'Roll number', width: 13, note: 'Optional.', example: '12'},
  {
    header: 'Academic year*',
    width: 16,
    note: 'Must already exist in the system, e.g. 2026-27.',
    example: '2026-27',
  },
  {
    header: 'Batch',
    width: 18,
    note: 'Optional. A batch that does not exist yet is created when you confirm.',
    example: '12 Sci A IT',
  },
  {header: 'Gender', width: 10, note: 'Optional.', example: 'M'},
  {
    header: 'Date of birth',
    width: 16,
    note: 'Optional. YYYY-MM-DD or DD-MM-YYYY.',
    example: '2009-04-17',
  },
  {header: 'Student mobile', width: 16, note: 'Optional. 10 digits.', example: '9876543210'},
  {header: 'Student email', width: 26, note: 'Optional.', example: 'aarav.patil@example.com'},
  {header: 'Parent/guardian name', width: 24, note: 'Optional.', example: 'Patil Sunil'},
  {header: 'Parent mobile', width: 16, note: 'Optional. 10 digits.', example: '9876501234'},
  {
    header: 'Password',
    width: 14,
    note: 'Optional. Leave blank and the system issues one you can print.',
    example: '',
  },
];

const READ_ME: readonly string[] = [
  'One row per student. Keep the heading row.',
  'Columns may be in any order, and common alternative headings are understood (Name, Std, Div, Roll no, Parent contact …).',
  'Any column this list does not name is kept against the student rather than dropped, so an ERP export can be uploaded as it comes.',
  'A PRN that is already in the system is not created twice. You are offered "update details" instead, which never touches a password.',
  'Leave Password blank unless the department issued one. Passwords are shown once, when you print the slips.',
  'Nothing is created until you confirm: the upload shows you the rows that are ready and the rows with problems first.',
];

export async function buildStudentImportTemplate(): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'IT Practice';
  // A fixed timestamp rather than `new Date()`: nothing about the template
  // depends on when it was built, and a date that moves on every download
  // reads like a version that changed when it did not.
  workbook.created = TEMPLATE_EPOCH;
  workbook.modified = TEMPLATE_EPOCH;

  const readMe = workbook.addWorksheet('Read me');
  readMe.columns = [{width: 110}];
  readMe.addRow(['Student import — how to fill this in']).font = {bold: true, size: 14};
  readMe.addRow([]);
  for (const line of READ_ME) {
    const row = readMe.addRow([`• ${line}`]);
    row.alignment = {wrapText: true, vertical: 'top'};
  }
  readMe.addRow([]);
  readMe.addRow(['Columns']).font = {bold: true};
  for (const column of COLUMNS) {
    const row = readMe.addRow([`${column.header}  —  ${column.note}`]);
    row.alignment = {wrapText: true, vertical: 'top'};
  }

  const sheet = workbook.addWorksheet('Students');
  sheet.columns = COLUMNS.map((column) => ({width: column.width}));

  const header = sheet.addRow(COLUMNS.map((column) => column.header));
  header.font = {bold: true};
  header.alignment = {vertical: 'middle'};
  // Frozen so a teacher scrolling 300 rows can still see which column is which.
  sheet.views = [{state: 'frozen', ySplit: 1}];

  const example = sheet.addRow(COLUMNS.map((column) => column.example));
  example.font = {italic: true, color: {argb: 'FF757575'}};

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
