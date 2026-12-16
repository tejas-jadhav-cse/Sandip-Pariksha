import {describe, expect, it} from 'vitest';
import {
  type UploadedPaperCover,
  buildUploadedPaperPreview,
  readSectionCode,
} from '../../lib/importers/paper';
import type {Table} from '../../lib/importers/table';
import {CONTEXT, GOOD, type Row, sheet} from '../helpers/question-sheets';

/**
 * A model paper or PYQ uploaded from the Papers screen (D-126): the question
 * bank's workbook with a Section column, held against the blueprint.
 */

const COVER: UploadedPaperCover = {
  title: 'Science model paper 1',
  streamCode: 'SCI',
  kind: 'MODEL',
  durationMin: 150,
  pyqYear: null,
};

function many(base: Row, count: number, prefix: string): Row[] {
  return Array.from({length: count}, (_, index) => ({
    ...base,
    body: `${prefix} ${index + 1}. ${base.body ?? ''}`,
    ...(base.rightItem ? {rightItem: `${prefix} right ${index + 1}`} : {}),
  }));
}

/** A question sheet with the Section column in front. */
function withSection(table: Table, sections: readonly string[]): Table {
  return {
    headers: ['Section*', ...table.headers],
    rows: table.rows.map((cells, index) => [sections[index] ?? '', ...cells]),
    rowNumbers: table.rowNumbers,
  };
}

function filled(type: Parameters<typeof sheet>[0], rows: Row[], section: string): Table {
  return withSection(
    sheet(type, rows),
    rows.map(() => section),
  );
}

function fullPaper(overrides: Partial<Record<string, Table>> = {}): Record<string, Table> {
  const code = sheet('CODE', [
    {...GOOD.CODE, body: 'Q8A option 1. Write HTML for a table.'},
    {...GOOD.CODE, body: 'Q8A option 2. Write HTML for a form.'},
    {...GOOD.CODE, body: 'Q8B option 1. Write a JavaScript function.', language: 'JS'},
    {...GOOD.CODE, body: 'Q8B option 2. Write a JavaScript loop.', language: 'JS'},
  ]);
  return {
    Q1_FIB: filled('FIB', many(GOOD.FIB, 10, 'Q1'), 'Q1'),
    Q2_TF: filled('TF', many(GOOD.TF, 10, 'Q2'), 'Q2'),
    Q3_MCQ1: filled('MCQ1', many(GOOD.MCQ1, 10, 'Q3'), 'Q3'),
    Q4_MCQ2: filled('MCQ2', many(GOOD.MCQ2, 10, 'Q4'), 'Q4'),
    Q5_MCQ3: filled('MCQ3', many(GOOD.MCQ3, 2, 'Q5'), 'Q5'),
    Q6_MATCH: filled('MATCH', many(GOOD.MATCH, 4, 'Q6'), 'Q6'),
    Q7_SHORT: filled('SHORT', many(GOOD.SHORT, 8, 'Q7'), 'Q7'),
    Q8_CODE: withSection(code, ['Q8A', 'Q8A', 'Q8B', 'Q8B']),
    ...overrides,
  } as Record<string, Table>;
}

describe('reading a Section cell', () => {
  it.each([
    ['Q4', 'Q4'],
    ['q 4', 'Q4'],
    ['4', 'Q4'],
    ['Q8a', 'Q8A'],
    ['Q8', 'Q8'],
    ['Q9', null],
    ['Section 2', null],
  ])('%s → %s', (raw, expected) => {
    expect(readSectionCode(raw)).toBe(expected);
  });
});

describe('an uploaded paper', () => {
  it('builds the board paper when every section is right', () => {
    const preview = buildUploadedPaperPreview(fullPaper(), CONTEXT, COVER);
    expect(preview.errors).toEqual([]);
    expect(preview.ok).toBe(true);
    expect(preview.items).toHaveLength(58);
    expect(preview.cover).toMatchObject({title: COVER.title, kind: 'MODEL', totalMarks: 80});
    // Q8 options carry their part as an OR group.
    expect(
      preview.items.filter((item) => item.section === 'Q8B').map((item) => item.orGroup),
    ).toEqual([2, 2]);
  });

  it('takes every mark from the blueprint, never from the file', () => {
    const preview = buildUploadedPaperPreview(fullPaper(), CONTEXT, COVER);
    const marks = Object.fromEntries(
      preview.items.map((item) => [item.section, item.question.marks]),
    );
    expect(marks).toMatchObject({Q1: 1, Q4: 2, Q5: 3, Q6: 1, Q7: 2, Q8A: 5, Q8B: 5});
    expect(preview.totalMarks).toBe(80);
  });

  it('refuses a row whose Section holds another kind of question', () => {
    const rows = many(GOOD.TF, 10, 'Q2');
    const sections = rows.map((_, index) => (index === 3 ? 'Q3' : 'Q2'));
    const preview = buildUploadedPaperPreview(
      fullPaper({Q2_TF: withSection(sheet('TF', rows), sections)}),
      CONTEXT,
      COVER,
    );
    expect(preview.ok).toBe(false);
    expect(preview.errors).toContainEqual(
      expect.objectContaining({
        sheetName: 'Q2_TF',
        rowNumber: 5,
        problems: [
          'Section Q3 holds one-correct multiple choice questions; this row is on the Q2_TF sheet',
        ],
      }),
    );
    // And the section that lost it is a question short.
    expect(preview.sections.find((check) => check.section === 'Q2')?.problems).toEqual([
      'Q2 has 9 questions; the paper needs 10',
    ]);
  });

  it('wants Q8A or Q8B, not Q8, and a Section on every row', () => {
    const code = sheet('CODE', [
      {...GOOD.CODE, body: 'Q8 option one.'},
      {...GOOD.CODE, body: 'Q8 option two.'},
    ]);
    const preview = buildUploadedPaperPreview(
      fullPaper({Q8_CODE: withSection(code, ['Q8', ''])}),
      CONTEXT,
      COVER,
    );
    const problems = preview.errors.flatMap((error) => error.problems);
    expect(problems).toContain('Section is Q8; write Q8A or Q8B, the part this option belongs to');
    expect(problems).toContain('Section is missing; write Q1 to Q7, or Q8A or Q8B for code');
  });

  it('says so when a sheet has no Section column at all', () => {
    const preview = buildUploadedPaperPreview(
      fullPaper({Q1_FIB: sheet('FIB', many(GOOD.FIB, 10, 'Q1'))}),
      CONTEXT,
      COVER,
    );
    expect(preview.errors.flatMap((error) => error.problems)).toContain(
      'The Q1_FIB sheet has no Section column',
    );
  });

  it('keeps the bank’s own row checks', () => {
    const rows = [...many(GOOD.MCQ2, 9, 'Q4'), {...GOOD.MCQ2, body: 'One letter', correct: 'A'}];
    const preview = buildUploadedPaperPreview(
      fullPaper({Q4_MCQ2: filled('MCQ2', rows, 'Q4')}),
      CONTEXT,
      COVER,
    );
    expect(preview.ok).toBe(false);
    expect(preview.errors.flatMap((error) => error.problems)).toContain(
      'Correct names 1 letter; a MCQ2 question needs 2',
    );
  });
});
