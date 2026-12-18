import type {RowProblem, StudentImportPreview, StudentImportRow} from './students';

/**
 * The ERP import check (Phase 2 §G6, D-139): what is wrong with a student
 * file, before anything is created.
 *
 * The import preview (`buildStudentImportPreview`) already refuses bad rows.
 * This adds what an ERP export typically gets wrong without any one row being
 * invalid: the same PRN twice, a PRN Excel has turned into a number, PRNs of
 * a different shape from the rest, and division names that do not match the
 * ones already in the system ("Div A", "a", "A " for "A"). Pure; the caller
 * supplies the preview and what the database knows.
 */

export type Severity = 'error' | 'warning' | 'info';

export interface ErpIssue {
  severity: Severity;
  /** A message key in `readiness.erp.issue`. */
  key: string;
  values: Record<string, string | number>;
  /** File rows (as Excel numbers them), at most 20, for the person fixing it. */
  rows: number[];
}

export interface ErpCheckResult {
  totalRows: number;
  /** Rows that would create a student. */
  wouldCreate: number;
  /** Rows whose PRN exists: their details would be updated, never the password. */
  wouldUpdate: number;
  /** Rows the import would skip. */
  errorRows: RowProblem[];
  issues: ErpIssue[];
}

export interface ErpContext {
  /** Stream code → divisions that already have students in it. */
  divisionsByCourse: ReadonlyMap<string, readonly string[]>;
  /** Stream code → "12th Science", for messages. */
  courseLabels: ReadonlyMap<string, string>;
}

const MAX_ROWS = 20;
const ORDER: Record<Severity, number> = {error: 0, warning: 1, info: 2};

/** "Div. A", "division a", " A " → "A". Used only to spot near-misses. */
export function divisionKey(name: string): string {
  return name
    .normalize('NFKC')
    .toUpperCase()
    .replace(/^\s*(DIVISION|DIV)\b\.?/, '')
    .replace(/[^A-Z0-9]/g, '');
}

/** What Excel does to a long number: 2.02612E+12. */
export function looksLikeExcelNumber(prn: string): boolean {
  return /^\d+(\.\d+)?e[+-]?\d+$/i.test(prn.trim());
}

export function erpCheck(preview: StudentImportPreview, context: ErpContext): ErpCheckResult {
  const issues: ErpIssue[] = [];
  const push = (severity: Severity, key: string, values: ErpIssue['values'], rows: number[] = []) =>
    issues.push({severity, key, values, rows: rows.slice(0, MAX_ROWS)});

  if (preview.missingColumns.length > 0) {
    push('error', 'missingColumns', {columns: preview.missingColumns.join(', ')});
  }
  if (preview.unknownColumns.length > 0) {
    push('info', 'unknownColumns', {columns: preview.unknownColumns.join(', ')});
  }

  // --- PRNs ----------------------------------------------------------------
  const everyRow: {rowNumber: number; prn: string}[] = [
    ...preview.ready,
    ...preview.existing,
    ...preview.errors.map((row) => ({rowNumber: row.rowNumber, prn: row.prn ?? ''})),
  ].filter((row) => row.prn !== '');

  const byPrn = new Map<string, number[]>();
  for (const row of everyRow) byPrn.set(row.prn, [...(byPrn.get(row.prn) ?? []), row.rowNumber]);
  for (const [prn, rows] of byPrn) {
    if (rows.length > 1) push('error', 'duplicatePrn', {prn, count: rows.length}, rows.sort((a, b) => a - b));
  }

  const scientific = everyRow.filter((row) => looksLikeExcelNumber(row.prn));
  if (scientific.length > 0) {
    push('error', 'prnAsNumber', {count: scientific.length, example: scientific[0]!.prn}, scientific.map((r) => r.rowNumber));
  }

  const lengths = new Map<number, number>();
  for (const row of everyRow) lengths.set(row.prn.length, (lengths.get(row.prn.length) ?? 0) + 1);
  const usual = [...lengths].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (usual !== undefined && everyRow.length >= 5) {
    const odd = everyRow.filter((row) => row.prn.length !== usual && !looksLikeExcelNumber(row.prn));
    if (odd.length > 0) {
      push('warning', 'prnLength', {count: odd.length, usual, example: odd[0]!.prn}, odd.map((r) => r.rowNumber));
    }
  }

  if (preview.existing.length > 0) {
    push('info', 'existingPrns', {count: preview.existing.length}, preview.existing.map((r) => r.rowNumber));
  }

  // --- Divisions -------------------------------------------------------------
  const good: StudentImportRow[] = [...preview.ready, ...preview.existing];
  const byCourse = new Map<string, Map<string, number[]>>();
  for (const row of good) {
    const divisions = byCourse.get(row.streamCode) ?? new Map<string, number[]>();
    divisions.set(row.division, [...(divisions.get(row.division) ?? []), row.rowNumber]);
    byCourse.set(row.streamCode, divisions);
  }

  for (const [course, divisions] of byCourse) {
    const label = context.courseLabels.get(course) ?? course;
    const known = context.divisionsByCourse.get(course) ?? [];

    // The same division spelled two ways inside the file.
    const spellings = new Map<string, string[]>();
    for (const name of divisions.keys()) {
      const key = divisionKey(name);
      spellings.set(key, [...(spellings.get(key) ?? []), name]);
    }
    for (const names of spellings.values()) {
      if (names.length > 1) {
        const rows = names.flatMap((name) => divisions.get(name) ?? []);
        push('warning', 'divisionSpelledTwice', {course: label, names: names.map((n) => `“${n}”`).join(', ')}, rows);
      }
    }

    if (known.length === 0) {
      push('info', 'divisionsFirstImport', {course: label, divisions: [...divisions.keys()].sort().join(', ')});
      continue;
    }

    const knownByKey = new Map(known.map((name) => [divisionKey(name), name]));
    for (const [name, rows] of divisions) {
      if (known.includes(name)) continue;
      const match = knownByKey.get(divisionKey(name));
      if (match) {
        push('warning', 'divisionVariant', {course: label, division: name, suggestion: match}, rows);
      } else {
        push('warning', 'divisionUnknown', {course: label, division: name, known: [...known].sort().join(', ')}, rows);
      }
    }
  }

  if (preview.newBatches.length > 0) {
    push('info', 'newBatches', {batches: preview.newBatches.join(', ')});
  }

  // Row-level refusals other than duplicate PRNs, which are listed above.
  const errorRows = preview.errors
    .map((row) => ({...row, problems: row.problems.filter((p) => !p.startsWith('Same PRN as row'))}))
    .filter((row) => row.problems.length > 0);
  if (errorRows.length > 0) push('error', 'rowProblems', {count: errorRows.length});

  issues.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return {
    totalRows: preview.totalRows,
    wouldCreate: preview.ready.length,
    wouldUpdate: preview.existing.length,
    errorRows,
    issues,
  };
}
