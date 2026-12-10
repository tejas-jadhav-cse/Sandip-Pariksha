import {describe, expect, it} from 'vitest';
import {buildQuestionPreview} from '../../lib/importers/questions';
import {readWorkbook} from '../../lib/importers/table';
import {SHEETS_IN_ORDER} from '../../lib/questions/definition';
import {QUESTION_TEMPLATE_FILENAME, buildQuestionTemplate} from '../../lib/templates/questions';
import {CONTEXT} from '../helpers/question-sheets';

/**
 * The round trip: download the template, upload it, get questions back.
 *
 * This is the test M3 did not have. The student template's headings and its
 * importer's aliases were written twice, drifted, and a teacher who downloaded
 * the file, filled it in and uploaded it was told it had no PRN column (D-39).
 * Here the workbook is generated, parsed and imported in one go, so the two
 * sides cannot come apart without this failing.
 */

async function importTemplate() {
  const bytes = await buildQuestionTemplate();
  const sheets = await readWorkbook(bytes, QUESTION_TEMPLATE_FILENAME);
  return {sheets, preview: buildQuestionPreview(sheets, CONTEXT)};
}

describe('the generated question workbook', () => {
  it('has a Read me sheet first, then one sheet per type in paper order', async () => {
    const bytes = await buildQuestionTemplate();
    const sheets = await readWorkbook(bytes, QUESTION_TEMPLATE_FILENAME);

    expect(Object.keys(sheets)).toEqual([
      'Read me',
      ...SHEETS_IN_ORDER.map((sheet) => sheet.sheetName),
    ]);
  });

  it('reads back with every required column recognised', async () => {
    const {preview} = await importTemplate();

    for (const sheet of preview.sheets) {
      expect(sheet.missingColumns, sheet.sheetName).toEqual([]);
    }
  });

  /** The example rows are what a teacher types over; they have to be valid. */
  it('imports its own example rows with no problems', async () => {
    const {preview} = await importTemplate();

    expect(preview.errors).toEqual([]);
    // One example per sheet, and two on Q6 because the pairs are the rows.
    expect(preview.questions).toHaveLength(SHEETS_IN_ORDER.length + 1);
    expect(preview.counts.MATCH).toBe(2);
  });

  it('does not report its own Read me sheet as a stray one', async () => {
    const {preview} = await importTemplate();
    expect(preview.ignoredSheets).toEqual([]);
  });

  it('gives every type a question with the marks its section carries', async () => {
    const {preview} = await importTemplate();

    const marks = Object.fromEntries(preview.questions.map((q) => [q.type, q.marks]));
    expect(marks).toEqual({
      FIB: 1,
      TF: 1,
      MCQ1: 1,
      MCQ2: 2,
      MCQ3: 3,
      MATCH: 1,
      SHORT: 2,
      CODE: 5,
    });
  });

  it('is byte-for-byte the same on two builds, so a download is not a new version', async () => {
    const [first, second] = await Promise.all([buildQuestionTemplate(), buildQuestionTemplate()]);
    expect(Buffer.from(second).equals(Buffer.from(first))).toBe(true);
  });
});
