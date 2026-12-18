import {describe, expect, it} from 'vitest';
import {divisionKey, erpCheck, looksLikeExcelNumber} from '../../lib/importers/erp-check';
import {buildStudentImportPreview, type ImportContext} from '../../lib/importers/students';
import type {Table} from '../../lib/importers/table';

/** The ERP import check (Phase 2 §G6, D-139): problems found before anything is made. */

const HEADERS = ['PRN', 'Full name', 'Standard', 'Stream', 'Division', 'Academic year'];

function table(rows: string[][], headers = HEADERS): Table {
  return {headers, rows, rowNumbers: rows.map((_, i) => i + 2)};
}

const row = (prn: string, division = 'A', stream = 'Science') => [prn, `Student ${prn}`, '12', stream, division, '2026-27'];

const context: ImportContext = {
  academicYears: ['2026-27'],
  streamCodes: ['SCI', 'COM', 'XI_COMMON'],
  existingPrns: new Set(['2026SUJC09999']),
  batchNames: [],
};

function check(rows: string[][], divisions: Record<string, string[]> = {SCI: ['A', 'B']}, headers?: string[]) {
  return erpCheck(buildStudentImportPreview(table(rows, headers), context), {
    divisionsByCourse: new Map(Object.entries(divisions)),
    courseLabels: new Map([['SCI', '12th Science'], ['COM', '12th Commerce']]),
  });
}

const keys = (result: ReturnType<typeof check>) => result.issues.map((issue) => issue.key);

describe('the ERP import check', () => {
  it('passes a clean file with nothing to say but what it would do', () => {
    const result = check([row('2026SUJC00001'), row('2026SUJC00002', 'B')]);
    expect(result.issues).toEqual([]);
    expect(result).toMatchObject({totalRows: 2, wouldCreate: 2, wouldUpdate: 0});
  });

  it('reports a PRN that appears twice, with both rows', () => {
    const result = check([row('2026SUJC00001'), row('2026SUJC00002'), row('2026SUJC00001')]);
    const issue = result.issues.find((i) => i.key === 'duplicatePrn')!;
    expect(issue).toMatchObject({severity: 'error', values: {prn: '2026SUJC00001', count: 2}, rows: [2, 4]});
    // Listed once, not again among the skipped rows' problems.
    expect(result.errorRows).toEqual([]);
  });

  it('spots PRNs Excel has turned into numbers', () => {
    expect(looksLikeExcelNumber('2.02612E+12')).toBe(true);
    expect(looksLikeExcelNumber('2026SUJC00001')).toBe(false);
    const result = check([row('2.02612E+12'), row('2026SUJC00002')]);
    expect(keys(result)).toContain('prnAsNumber');
  });

  it('warns about PRNs of a different length from the rest', () => {
    const rows = ['01', '02', '03', '04', '05'].map((n) => row(`2026SUJC000${n}`));
    rows.push(row('2026SUJC1'));
    const issue = check(rows).issues.find((i) => i.key === 'prnLength')!;
    expect(issue).toMatchObject({severity: 'warning', values: {usual: 13, example: '2026SUJC1'}, rows: [7]});
  });

  it('says which students already exist (details updated, passwords never)', () => {
    const result = check([row('2026SUJC09999')]);
    expect(result.wouldUpdate).toBe(1);
    expect(result.issues.find((i) => i.key === 'existingPrns')!.severity).toBe('info');
  });

  it('matches near-miss division names to the existing ones', () => {
    expect(divisionKey('Div. A')).toBe('A');
    expect(divisionKey('division b')).toBe('B');
    expect(divisionKey(' a ')).toBe('A');
    const issue = check([row('2026SUJC00001', 'Div A')]).issues.find((i) => i.key === 'divisionVariant')!;
    expect(issue.values).toMatchObject({division: 'Div A', suggestion: 'A', course: '12th Science'});
  });

  it('flags a division that does not exist yet, naming the ones that do', () => {
    const issue = check([row('2026SUJC00001', 'E')]).issues.find((i) => i.key === 'divisionUnknown')!;
    expect(issue.values).toMatchObject({division: 'E', known: 'A, B'});
  });

  it('flags one division spelled two ways within the file', () => {
    expect(keys(check([row('2026SUJC00001', 'A'), row('2026SUJC00002', 'a')]))).toContain('divisionSpelledTwice');
  });

  it('on a first import, lists the divisions instead of calling them unknown', () => {
    const result = check([row('2026SUJC00001', 'A', 'Commerce')], {SCI: ['A']});
    expect(keys(result)).toEqual(['divisionsFirstImport']);
  });

  it('reports missing columns once, and nothing would be created', () => {
    const result = check([['2026SUJC00001', 'X']], {}, ['PRN', 'Name']);
    expect(result.issues[0]).toMatchObject({severity: 'error', key: 'missingColumns'});
    expect(result.wouldCreate).toBe(0);
  });

  it('puts errors first, then warnings, then notes', () => {
    const result = check([row('2026SUJC09999'), row('2026SUJC00001', 'Z'), row('2026SUJC00001')]);
    const order = result.issues.map((i) => i.severity);
    expect(order).toEqual([...order].sort((a, b) => ['error', 'warning', 'info'].indexOf(a) - ['error', 'warning', 'info'].indexOf(b)));
  });
});
