import ExcelJS from 'exceljs';
import {
  type FieldKey,
  type QuestionTypeCode,
  SHEETS_IN_ORDER,
} from '../../../lib/questions/definition';

/**
 * A small question workbook for the import spec (spec §13.2).
 *
 * One good row of every type, so every sheet of the template is exercised, and
 * two deliberately bad ones — the two mistakes a teacher actually makes: a Q4
 * with one correct letter instead of two, and a concept code that is not in the
 * syllabus because the chapter was renumbered.
 *
 * Every good row hangs off chapter 1 of Science, so the spec can watch one
 * chapter's coverage move rather than hunting for a change across six.
 */

/** Everything this file writes starts with it, so cleanup is one query. */
export const E2E_PREFIX = '[E2E-M5]';

export const CHAPTER_CODE = 'SCI-1';
export const CHAPTER_NAME = 'Advanced Web Designing';

/** Good rows, by type. The two bad ones are extra. */
export const GOOD_COUNT = 8;
export const BAD_COUNT = 2;

/** The concept a row is filed against, and the problem each bad row raises. */
export const BAD_CONCEPT_CODE = 'SCI-9.9.9';
export const BAD_MCQ2_PROBLEM = 'Correct names 1 letter; a MCQ2 question needs 2';
export const BAD_CONCEPT_PROBLEM = `Concept code “${BAD_CONCEPT_CODE}” is not in the live syllabus`;

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

type Row = Partial<Record<FieldKey, string>>;

const GOOD: Record<QuestionTypeCode, Row> = {
  FIB: {
    conceptCode: 'SCI-1.1.1',
    body: `${E2E_PREFIX} The ____ attribute makes an audio element show its play button.`,
    answer: 'controls',
    acceptedAnswers: 'control',
  },
  TF: {
    conceptCode: 'SCI-1.1.1',
    body: `${E2E_PREFIX} The audio element can play sound without a plug-in.`,
    answer: 'True',
  },
  MCQ1: {
    conceptCode: 'SCI-1.1.2',
    body: `${E2E_PREFIX} Which tag embeds a video in a page?`,
    optionA: '<audio>',
    optionB: '<video>',
    optionC: '<media>',
    optionD: '<embed>',
    correct: 'B',
  },
  MCQ2: {
    conceptCode: 'SCI-1.1.2',
    body: `${E2E_PREFIX} Which two attributes belong to the video tag?`,
    optionA: 'controls',
    optionB: 'autoplay',
    optionC: 'align',
    optionD: 'bgcolor',
    optionE: 'cellpadding',
    correct: 'A,B',
  },
  MCQ3: {
    conceptCode: 'SCI-1.2.1',
    body: `${E2E_PREFIX} Which three are form controls?`,
    optionA: 'text box',
    optionB: 'radio button',
    optionC: 'check box',
    optionD: 'marquee',
    optionE: 'table row',
    optionF: 'list item',
    correct: 'A,B,C',
  },
  MATCH: {
    conceptCode: 'SCI-1.2.1',
    body: `${E2E_PREFIX} <textarea>`,
    rightItem: 'A box for several lines of text',
    distractors: 'A box for one line of text',
  },
  SHORT: {
    conceptCode: 'SCI-1.1.2',
    body: `${E2E_PREFIX} Explain any two attributes of the video element.`,
    modelAnswer: 'controls shows the play button; poster shows an image before play begins.',
    markingPoints: 'One attribute explained — 1\nA second attribute explained — 1',
  },
  CODE: {
    conceptCode: 'SCI-1.2.1',
    body: `${E2E_PREFIX} Write HyperText Markup Language code for a form with a text box and a submit button.`,
    language: 'HTML',
    modelAnswer: '<form>\n  <input type="text" name="n">\n  <input type="submit">\n</form>',
    markingPoints:
      'form tag — 1\ninput type text — 1\nname attribute — 1\nsubmit button — 1\nCloses the form — 1',
  },
};

/** The two rows that must not import, each with its own reason. */
const BAD: Partial<Record<QuestionTypeCode, Row[]>> = {
  MCQ2: [{...GOOD.MCQ2, body: `${E2E_PREFIX} A Q4 with only one correct letter.`, correct: 'A'}],
  FIB: [
    {
      ...GOOD.FIB,
      conceptCode: BAD_CONCEPT_CODE,
      body: `${E2E_PREFIX} A ____ question filed against a chapter that moved.`,
    },
  ],
};

export async function questionsXlsx(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();

  // A "Read me" sheet first, exactly like the template a teacher downloads,
  // so the upload proves the reader finds the sheets with the columns on them.
  const readMe = workbook.addWorksheet('Read me');
  readMe.addRow(['One sheet per question type.']);

  for (const definition of SHEETS_IN_ORDER) {
    const sheet = workbook.addWorksheet(definition.sheetName);
    sheet.addRow(definition.columns.map((column) => column.header));

    for (const row of [GOOD[definition.type], ...(BAD[definition.type] ?? [])]) {
      sheet.addRow(definition.columns.map((column) => row[column.key] ?? ''));
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}

/**
 * The row the bad entries land on, which the review screen prints.
 * Header on row 1, the good row on row 2, the bad one on row 3.
 */
export const BAD_ROW_NUMBER = 3;
