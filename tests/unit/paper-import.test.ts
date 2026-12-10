import {describe, expect, it} from 'vitest';
import {
  PAPER_SHEET_NAME,
  buildPaperPreview,
  questionsExpected,
  readPaperCover,
} from '../../lib/importers/paper';
import type {Table} from '../../lib/importers/table';
import {sheetFor} from '../../lib/questions/definition';
import {sectionsInOrder} from '../../lib/questions/sections';
import {SCIENCE_BLUEPRINT} from '../../prisma/seed/blueprints';
import {CONTEXT, GOOD, type Row, sheet} from '../helpers/question-sheets';

/**
 * A whole question paper from one workbook (spec §13.3).
 *
 * The question sheets are the bank's own, so the interesting part is the
 * arithmetic: does this file make the paper the board prints? A live exam
 * built from a file that is two questions short is found at nine in the
 * morning by three hundred students, which is why the check is here and not
 * on the screen.
 */

const COVER_HEADERS = ['Title*', 'Stream*', 'Kind*', 'Duration (min)*', 'Total marks*', 'PYQ year'];

function cover(values: Partial<Record<string, string>> = {}): Table {
  const row = {
    title: 'Science mock 1',
    stream: 'SCI',
    kind: 'Model',
    duration: '150',
    totalMarks: '80',
    pyqYear: '',
    ...values,
  };
  return {
    headers: COVER_HEADERS,
    rows: [[row.title, row.stream, row.kind, row.duration, row.totalMarks, row.pyqYear]],
    rowNumbers: [2],
  };
}

/** Many copies of one row, each with a body of its own so none is a duplicate. */
function many(base: Row, count: number, prefix: string): Row[] {
  return Array.from({length: count}, (_, index) => ({
    ...base,
    body: `${prefix} ${index + 1}. ${base.body ?? ''}`,
    ...(base.rightItem ? {rightItem: `${prefix} right ${index + 1}`} : {}),
  }));
}

/** The Q8 sheet with the paper template's extra OR group column. */
function codeSheet(rows: {row: Row; orGroup: string}[]): Table {
  const base = sheet(
    'CODE',
    rows.map((entry) => entry.row),
  );
  return {
    headers: [...base.headers, 'OR group'],
    rows: base.rows.map((cells, index) => [...cells, rows[index]?.orGroup ?? '']),
    rowNumbers: base.rowNumbers,
  };
}

/** A Science paper that fills every section exactly. */
function fullPaper(overrides: {cover?: Table; code?: Table} = {}): Record<string, Table> {
  return {
    [PAPER_SHEET_NAME]: overrides.cover ?? cover(),
    Q1_FIB: sheet('FIB', many(GOOD.FIB, 10, 'Q1')),
    Q2_TF: sheet('TF', many(GOOD.TF, 10, 'Q2')),
    Q3_MCQ1: sheet('MCQ1', many(GOOD.MCQ1, 10, 'Q3')),
    Q4_MCQ2: sheet('MCQ2', many(GOOD.MCQ2, 10, 'Q4')),
    Q5_MCQ3: sheet('MCQ3', many(GOOD.MCQ3, 2, 'Q5')),
    Q6_MATCH: sheet('MATCH', many(GOOD.MATCH, 4, 'Q6')),
    Q7_SHORT: sheet('SHORT', many(GOOD.SHORT, 8, 'Q7')),
    Q8_CODE:
      overrides.code ??
      codeSheet([
        {row: {...GOOD.CODE, body: 'Q8A option 1. Write HTML for a table.'}, orGroup: '1'},
        {row: {...GOOD.CODE, body: 'Q8A option 2. Write HTML for a form.'}, orGroup: '1'},
        {
          row: {...GOOD.CODE, body: 'Q8B option 1. Write a JavaScript function.', language: 'JS'},
          orGroup: '2',
        },
        {
          row: {...GOOD.CODE, body: 'Q8B option 2. Write a JavaScript loop.', language: 'JS'},
          orGroup: '2',
        },
      ]),
  };
}

describe('the cover sheet', () => {
  it('reads the paper’s details', () => {
    const {cover: read, problems} = readPaperCover(cover(), ['SCI', 'COM']);
    expect(problems).toEqual([]);
    expect(read).toEqual({
      title: 'Science mock 1',
      streamCode: 'SCI',
      kind: 'MODEL',
      durationMin: 150,
      totalMarks: 80,
      pyqYear: null,
    });
  });

  it('says so when the sheet is not there at all', () => {
    const {problems} = readPaperCover(undefined, ['SCI']);
    expect(problems[0]).toContain('no “Paper” sheet');
  });

  it('refuses a stream this system does not have', () => {
    const {problems} = readPaperCover(cover({stream: 'ARTS'}), ['SCI', 'COM']);
    expect(problems).toContain('Stream “ARTS” is not set up in this system');
  });

  it('refuses a kind that is not one of the three', () => {
    const {problems} = readPaperCover(cover({kind: 'Practice'}), ['SCI']);
    expect(problems).toContain('Kind is “Practice”; write Live, Model or PYQ');
  });

  it('refuses a duration that is not a number', () => {
    const {problems} = readPaperCover(cover({duration: 'two hours'}), ['SCI']);
    expect(problems[0]).toContain('Duration is “two hours”');
  });
});

describe('a paper that matches the blueprint', () => {
  it('is accepted, with every section filled', () => {
    const preview = buildPaperPreview(fullPaper(), CONTEXT);

    expect(preview.coverProblems).toEqual([]);
    expect(preview.errors).toEqual([]);
    expect(preview.sections.every((check) => check.problems.length === 0)).toBe(true);
    expect(preview.ok).toBe(true);
  });

  it('puts every question in its own section, numbered in file order', () => {
    const preview = buildPaperPreview(fullPaper(), CONTEXT);

    const bySection = new Map<string, number>();
    for (const item of preview.items) {
      bySection.set(item.section, (bySection.get(item.section) ?? 0) + 1);
    }

    expect(Object.fromEntries(bySection)).toEqual({
      Q1: 10,
      Q2: 10,
      Q3: 10,
      Q4: 10,
      Q5: 2,
      Q6: 4,
      Q7: 8,
      Q8A: 2,
      Q8B: 2,
    });
    expect(
      preview.items.filter((item) => item.section === 'Q1').map((item) => item.position),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('counts what each section is supposed to carry', () => {
    const expected = Object.fromEntries(
      sectionsInOrder(SCIENCE_BLUEPRINT).map((section) => [
        section.code,
        questionsExpected(section),
      ]),
    );
    expect(expected).toEqual({
      Q1: 10,
      Q2: 10,
      Q3: 10,
      Q4: 10,
      Q5: 2,
      Q6: 4,
      Q7: 8,
      Q8A: 2,
      Q8B: 2,
    });
  });
});

describe('a paper that does not', () => {
  it('reports a section that is short', () => {
    const sheets = fullPaper();
    sheets.Q1_FIB = sheet('FIB', many(GOOD.FIB, 9, 'Q1'));

    const preview = buildPaperPreview(sheets, CONTEXT);
    const q1 = preview.sections.find((check) => check.section === 'Q1');

    expect(q1).toMatchObject({found: 9, expected: 10});
    expect(q1?.problems[0]).toBe('Q1 has 9 questions; the paper needs 10');
    expect(preview.ok).toBe(false);
  });

  it('reports a section with one too many', () => {
    const sheets = fullPaper();
    sheets.Q5_MCQ3 = sheet('MCQ3', many(GOOD.MCQ3, 3, 'Q5'));

    const preview = buildPaperPreview(sheets, CONTEXT);
    expect(preview.sections.find((check) => check.section === 'Q5')?.problems[0]).toBe(
      'Q5 has 3 questions; the paper needs 2',
    );
  });

  /**
   * Q8A and Q8B are both CODE, and in Commerce both are HTML, so the language
   * cannot say which part a question is for. The OR group has to.
   */
  it('refuses a Q8 row with no OR group', () => {
    const sheets = fullPaper({
      code: codeSheet([
        {row: {...GOOD.CODE, body: 'Q8A option 1.'}, orGroup: ''},
        {row: {...GOOD.CODE, body: 'Q8A option 2.'}, orGroup: '1'},
        {row: {...GOOD.CODE, body: 'Q8B option 1.', language: 'JS'}, orGroup: '2'},
        {row: {...GOOD.CODE, body: 'Q8B option 2.', language: 'JS'}, orGroup: '2'},
      ]),
    });

    const preview = buildPaperPreview(sheets, CONTEXT);
    expect(preview.errors[0]?.problems[0]).toBe(
      'OR group is missing; write 1 for Q8A or 2 for Q8B',
    );
  });

  it('refuses JavaScript in Q8A of a Science paper', () => {
    const sheets = fullPaper({
      code: codeSheet([
        {row: {...GOOD.CODE, body: 'Q8A option 1.', language: 'JS'}, orGroup: '1'},
        {row: {...GOOD.CODE, body: 'Q8A option 2.'}, orGroup: '1'},
        {row: {...GOOD.CODE, body: 'Q8B option 1.', language: 'JS'}, orGroup: '2'},
        {row: {...GOOD.CODE, body: 'Q8B option 2.', language: 'JS'}, orGroup: '2'},
      ]),
    });

    const preview = buildPaperPreview(sheets, CONTEXT);
    expect(preview.sections.find((check) => check.section === 'Q8A')?.problems).toContain(
      'Q8A must be HTML',
    );
  });

  it('refuses a question from another stream', () => {
    const sheets = fullPaper();
    sheets.Q1_FIB = sheet('FIB', [
      {...GOOD.FIB, conceptCode: 'COM-2.1.1', body: 'A ____ question from Commerce.'},
      ...many(GOOD.FIB, 9, 'Q1'),
    ]);

    const preview = buildPaperPreview(sheets, CONTEXT);
    expect(preview.errors[0]?.problems[0]).toBe(
      'COM-2.1.1 belongs to COM, and this paper is for SCI',
    );
  });

  it('carries a bad row’s own problems through from the bank importer', () => {
    const sheets = fullPaper();
    sheets.Q4_MCQ2 = sheet('MCQ2', [{...GOOD.MCQ2, correct: 'A'}, ...many(GOOD.MCQ2, 9, 'Q4')]);

    const preview = buildPaperPreview(sheets, CONTEXT);
    expect(preview.errors[0]?.problems[0]).toBe('Correct names 1 letter; a MCQ2 question needs 2');
    expect(preview.ok).toBe(false);
  });

  it('finds a cover sheet named something else, rather than giving up', () => {
    const sheets = fullPaper();
    delete sheets[PAPER_SHEET_NAME];
    sheets['Paper details'] = cover();

    const preview = buildPaperPreview(sheets, CONTEXT);
    expect(preview.coverProblems).toEqual([]);
    expect(preview.cover?.title).toBe('Science mock 1');
  });
});

describe('the Q8 sheet definition', () => {
  it('heads its question column “Task”, which the paper file keeps', () => {
    expect(sheetFor('CODE').columns.find((column) => column.key === 'body')?.header).toBe('Task*');
  });
});
