import type {Table} from './table';

/**
 * The student list from the department's ERP export (spec §13.5).
 *
 * Pure: it takes a `Table` and what the database already knows, and returns
 * what would happen. Nothing is written here, which is what lets the faculty
 * screen show a preview that is exactly what "Confirm" will do.
 *
 * The department's file is not ours. Columns arrive in any order, under any of
 * several names, with extra columns nobody asked for — so headers are matched
 * by alias and anything unrecognised is kept rather than dropped (spec §13.5:
 * "Unknown columns go to StudentProfile.extra").
 */

export const CANONICAL_FIELDS = [
  'prn',
  'fullName',
  'standard',
  'stream',
  'division',
  'rollNo',
  'academicYear',
  'batch',
  'gender',
  'dob',
  'mobile',
  'email',
  'parentName',
  'parentMobile',
  'password',
] as const;

export type CanonicalField = (typeof CANONICAL_FIELDS)[number];

/**
 * Header text this project will answer to, normalised (lower case, runs of
 * anything that is not a letter or digit collapsed to one space).
 *
 * The first entry of each list is the heading the generated template uses.
 */
const ALIASES: Record<CanonicalField, readonly string[]> = {
  prn: ['prn', 'prn no', 'prn number', 'permanent registration number', 'login id', 'login'],
  fullName: ['full name', 'name', 'student name', 'student full name', 'name of student'],
  standard: ['standard', 'std', 'class'],
  stream: ['stream', 'stream name', 'course'],
  division: ['division', 'div', 'section'],
  rollNo: ['roll number', 'roll no', 'rollno', 'roll'],
  academicYear: ['academic year', 'year', 'session', 'academic session'],
  batch: ['batch', 'batch name'],
  gender: ['gender', 'sex'],
  dob: ['date of birth', 'dob', 'birth date', 'birthdate'],
  mobile: ['student mobile', 'mobile', 'mobile number', 'student contact', 'phone', 'contact'],
  email: ['student email', 'email', 'email id', 'e mail', 'email address'],
  parentName: [
    'parent guardian name',
    'parent name',
    'guardian name',
    'father name',
    'fathers name',
    'parent',
  ],
  parentMobile: [
    'parent mobile',
    'guardian mobile',
    'parent contact',
    'parent mobile number',
    'parent phone',
  ],
  password: ['password', 'initial password'],
};

const REQUIRED: readonly CanonicalField[] = [
  'prn',
  'fullName',
  'standard',
  'stream',
  'division',
  'academicYear',
];

/** Stream wording a department might use, mapped to our `Stream.code`. */
const STREAM_CODES: Record<string, string> = {
  science: 'SCI',
  sci: 'SCI',
  commerce: 'COM',
  com: 'COM',
  comm: 'COM',
  common: 'XI_COMMON',
  'xi common': 'XI_COMMON',
  general: 'XI_COMMON',
};

export function normaliseHeader(header: string): string {
  return (
    header
      .toLowerCase()
      // Apostrophes are dropped, not turned into a gap, so "Father's Name"
      // normalises to "fathers name" rather than "father s name".
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  );
}

export function fieldForHeader(header: string): CanonicalField | null {
  const normalised = normaliseHeader(header);
  if (normalised === '') return null;
  for (const field of CANONICAL_FIELDS) {
    if (ALIASES[field].includes(normalised)) return field;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

export interface StudentImportRow {
  /** 1-based row in the file, counting the header — what Excel shows. */
  rowNumber: number;
  prn: string;
  fullName: string;
  standard: number;
  streamCode: string;
  division: string;
  rollNo: string | null;
  academicYear: string;
  batch: string | null;
  gender: string | null;
  /** UTC midnight, so a birthday cannot drift a day on a UTC host. */
  dob: Date | null;
  mobile: string | null;
  email: string | null;
  parentName: string | null;
  parentMobile: string | null;
  /** From the file, when the department supplied one. Otherwise generated. */
  password: string | null;
  /** Every column we did not recognise, by its original heading. */
  extra: Record<string, string>;
}

export interface RowProblem {
  rowNumber: number;
  prn: string | null;
  fullName: string | null;
  /** All of them, worst first. The screen shows these joined. */
  problems: string[];
}

export interface StudentImportPreview {
  /** Data rows in the file, excluding the header and blank lines. */
  totalRows: number;
  /** Rows that would create a new student. */
  ready: StudentImportRow[];
  /** Rows whose PRN is already in the system. Offered as "update details". */
  existing: StudentImportRow[];
  errors: RowProblem[];
  /** Headings kept verbatim in `extra`, so the screen can name them. */
  unknownColumns: string[];
  /** Required headings the file does not have at all. */
  missingColumns: CanonicalField[];
  /** Batch names in the file that do not exist yet (created on confirm). */
  newBatches: string[];
}

export interface ImportContext {
  /** `AcademicYear.label` values that exist. */
  academicYears: readonly string[];
  /** `Stream.code` values that exist. */
  streamCodes: readonly string[];
  /** PRNs already in the system. */
  existingPrns: ReadonlySet<string>;
  /** `Batch.name` values that exist, for the "new batch" count. */
  batchNames?: readonly string[];
  /** Shortest password the file may carry. Defaults to the auth policy's 8. */
  minPasswordLength?: number;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export function buildStudentImportPreview(
  table: Table,
  context: ImportContext,
): StudentImportPreview {
  const columns = table.headers.map((header) => ({header, field: fieldForHeader(header)}));
  const present = new Set(columns.map((column) => column.field).filter(Boolean));
  const missingColumns = REQUIRED.filter((field) => !present.has(field));
  const unknownColumns = columns
    .filter((column) => column.field === null && column.header.trim() !== '')
    .map((column) => column.header);

  const ready: StudentImportRow[] = [];
  const existing: StudentImportRow[] = [];
  const errors: RowProblem[] = [];
  const newBatches = new Set<string>();
  const knownBatches = new Set(context.batchNames ?? []);
  const seenPrns = new Map<string, number>();

  // A file missing a required column cannot produce a single good row, so say
  // that once rather than repeating it on all 172 of them.
  if (missingColumns.length > 0) {
    return {
      totalRows: table.rows.length,
      ready: [],
      existing: [],
      errors: [],
      unknownColumns,
      missingColumns,
      newBatches: [],
    };
  }

  table.rows.forEach((cells, index) => {
    const rowNumber = table.rowNumbers[index] ?? index + 2;
    const value = (field: CanonicalField): string => {
      const at = columns.findIndex((column) => column.field === field);
      return at === -1 ? '' : (cells[at] ?? '').trim();
    };

    const problems: string[] = [];
    const prn = value('prn');
    const fullName = value('fullName');

    for (const field of REQUIRED) {
      if (value(field) === '') problems.push(`${LABELS[field]} is missing`);
    }

    const firstSeenAt = seenPrns.get(prn);
    if (prn !== '' && firstSeenAt !== undefined) {
      problems.push(`Same PRN as row ${firstSeenAt}`);
    } else if (prn !== '') {
      seenPrns.set(prn, rowNumber);
    }

    const standard = parseStandard(value('standard'));
    if (value('standard') !== '' && standard === null) {
      problems.push(`Standard is “${value('standard')}”; use 11 or 12`);
    }

    const streamCode = STREAM_CODES[normaliseHeader(value('stream'))] ?? null;
    if (value('stream') !== '' && streamCode === null) {
      problems.push(`Stream is “${value('stream')}”; use Science, Commerce or Common`);
    } else if (streamCode !== null && !context.streamCodes.includes(streamCode)) {
      problems.push(`Stream “${value('stream')}” is not set up in this system`);
    } else if (standard !== null && streamCode !== null) {
      // Std 11 is one common syllabus; Std 12 splits (spec §1).
      if (standard === 11 && streamCode !== 'XI_COMMON') {
        problems.push('Standard 11 has one common stream; use Common');
      }
      if (standard === 12 && streamCode === 'XI_COMMON') {
        problems.push('Standard 12 has no Common stream; use Science or Commerce');
      }
    }

    const academicYear = value('academicYear');
    if (academicYear !== '' && !context.academicYears.includes(academicYear)) {
      problems.push(`Academic year “${academicYear}” does not exist yet`);
    }

    const mobile = checkMobile(value('mobile'), 'Student mobile', problems);
    const parentMobile = checkMobile(value('parentMobile'), 'Parent mobile', problems);

    const email = value('email');
    if (email !== '' && !looksLikeEmail(email)) {
      problems.push(`Student email “${email}” does not look like an email address`);
    }

    const rawDob = value('dob');
    const dob = rawDob === '' ? null : parseDate(rawDob);
    if (rawDob !== '' && dob === null) {
      problems.push(`Date of birth is “${rawDob}”; use YYYY-MM-DD or DD-MM-YYYY`);
    }

    const password = value('password');
    const minLength = context.minPasswordLength ?? 8;
    if (password !== '' && password.length < minLength) {
      problems.push(`Password is shorter than ${minLength} characters`);
    }

    if (problems.length > 0) {
      errors.push({rowNumber, prn: prn || null, fullName: fullName || null, problems});
      return;
    }

    const batch = value('batch') || null;
    if (batch && !knownBatches.has(batch)) newBatches.add(batch);

    const extra: Record<string, string> = {};
    columns.forEach((column, at) => {
      if (column.field !== null) return;
      const cell = (cells[at] ?? '').trim();
      if (cell !== '') extra[column.header] = cell;
    });

    const row: StudentImportRow = {
      rowNumber,
      prn,
      fullName,
      // Safe: a null standard or stream already pushed a problem and returned.
      standard: standard as number,
      streamCode: streamCode as string,
      division: value('division'),
      rollNo: value('rollNo') || null,
      academicYear,
      batch,
      gender: value('gender') || null,
      dob,
      mobile,
      email: email || null,
      parentName: value('parentName') || null,
      parentMobile,
      password: password || null,
      extra,
    };

    if (context.existingPrns.has(prn)) existing.push(row);
    else ready.push(row);
  });

  return {
    totalRows: table.rows.length,
    ready,
    existing,
    errors,
    unknownColumns,
    missingColumns,
    newBatches: [...newBatches],
  };
}

const LABELS: Record<CanonicalField, string> = {
  prn: 'PRN',
  fullName: 'Full name',
  standard: 'Standard',
  stream: 'Stream',
  division: 'Division',
  rollNo: 'Roll number',
  academicYear: 'Academic year',
  batch: 'Batch',
  gender: 'Gender',
  dob: 'Date of birth',
  mobile: 'Student mobile',
  email: 'Student email',
  parentName: 'Parent name',
  parentMobile: 'Parent mobile',
  password: 'Password',
};

function parseStandard(text: string): number | null {
  if (!/^(11|12)$/.test(text.trim())) return null;
  return Number(text.trim());
}

/**
 * A 10-digit Indian mobile, with the decorations a spreadsheet collects.
 *
 * `+91`, a leading `0`, spaces and dashes are all stripped; anything left that
 * is not exactly ten digits is reported with its length, because "has 9
 * digits" tells the person what to look for and "is invalid" does not.
 */
export function normaliseMobile(text: string): string | null {
  const digits = text.replace(/[\s()+-]/g, '');
  const bare = digits.replace(/^(?:91|0)(?=\d{10}$)/, '');
  return /^\d{10}$/.test(bare) ? bare : null;
}

function checkMobile(text: string, label: string, problems: string[]): string | null {
  if (text.trim() === '') return null;
  const mobile = normaliseMobile(text);
  if (mobile) return mobile;

  const digits = text.replace(/\D/g, '').length;
  problems.push(
    digits > 0 ? `${label} has ${digits} digits` : `${label} “${text}” is not a 10-digit number`,
  );
  return null;
}

function looksLikeEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(text);
}

/**
 * `YYYY-MM-DD` or `DD-MM-YYYY` (spec §13.5), slashes accepted, at UTC
 * midnight. The calendar is checked, so 31-02-2008 is refused rather than
 * silently rolling into March.
 */
export function parseDate(text: string): Date | null {
  const parts = text.trim().split(/[-/.]/);
  if (parts.length !== 3) return null;

  let year: number;
  let month: number;
  let day: number;

  if ((parts[0] ?? '').length === 4) {
    [year, month, day] = [Number(parts[0]), Number(parts[1]), Number(parts[2])];
  } else if ((parts[2] ?? '').length === 4) {
    [day, month, year] = [Number(parts[0]), Number(parts[1]), Number(parts[2])];
  } else {
    return null;
  }

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const date = new Date(Date.UTC(year, month - 1, day));
  const real =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? date : null;
}
