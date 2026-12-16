import ExcelJS from 'exceljs';
import {
  type FieldKey,
  type QuestionTypeCode,
  SHEETS_IN_ORDER,
} from '../../../lib/questions/definition';

/**
 * A whole Science board paper as the Papers screen's workbook (D-126): the
 * question bank template with a Section column in front of every sheet.
 *
 * Every body starts with `prefix`, so a spec can find and remove exactly
 * what it uploaded. `wrongSection` marks one true-or-false row as Q3, the
 * mistake the screen has to catch.
 */

type Row = Partial<Record<FieldKey, string>>;

const BASE: Record<QuestionTypeCode, Row> = {
  FIB: {
    conceptCode: 'SCI-1.1.1',
    body: 'The ____ attribute shows the play button.',
    answer: 'controls',
  },
  TF: {conceptCode: 'SCI-1.1.1', body: 'The audio element needs no plug-in.', answer: 'True'},
  MCQ1: {
    conceptCode: 'SCI-1.1.2',
    body: 'Which tag embeds a video?',
    optionA: '<audio>',
    optionB: '<video>',
    optionC: '<media>',
    optionD: '<embed>',
    correct: 'B',
  },
  MCQ2: {
    conceptCode: 'SCI-1.1.2',
    body: 'Which two attributes belong to the video tag?',
    optionA: 'controls',
    optionB: 'autoplay',
    optionC: 'align',
    optionD: 'bgcolor',
    optionE: 'cellpadding',
    correct: 'A,B',
  },
  MCQ3: {
    conceptCode: 'SCI-1.2.1',
    body: 'Which three are form controls?',
    optionA: 'text box',
    optionB: 'radio button',
    optionC: 'check box',
    optionD: 'marquee',
    optionE: 'table row',
    optionF: 'list item',
    correct: 'A,B,C',
  },
  MATCH: {conceptCode: 'SCI-1.2.1', body: '<textarea>', rightItem: 'Several lines of text'},
  SHORT: {
    conceptCode: 'SCI-1.1.2',
    body: 'Explain two attributes of the video element.',
    modelAnswer: 'controls shows the play button; poster shows an image first.',
    markingPoints: 'One attribute — 1\nA second attribute — 1',
  },
  CODE: {
    conceptCode: 'SCI-1.2.1',
    body: 'Write HTML for a form with a text box.',
    language: 'HTML',
    modelAnswer: '<form><input type="text"></form>',
    markingPoints: 'form — 1\ninput — 1\ntype — 1\nname — 1\nclose — 1',
  },
};

const SHAPE: {section: string; type: QuestionTypeCode; count: number; language?: string}[] = [
  {section: 'Q1', type: 'FIB', count: 10},
  {section: 'Q2', type: 'TF', count: 10},
  {section: 'Q3', type: 'MCQ1', count: 10},
  {section: 'Q4', type: 'MCQ2', count: 10},
  {section: 'Q5', type: 'MCQ3', count: 2},
  {section: 'Q6', type: 'MATCH', count: 4},
  {section: 'Q7', type: 'SHORT', count: 8},
  {section: 'Q8A', type: 'CODE', count: 2, language: 'HTML'},
  {section: 'Q8B', type: 'CODE', count: 2, language: 'JS'},
];

export const PAPER_QUESTIONS = SHAPE.reduce((sum, part) => sum + part.count, 0);

export async function paperXlsx(prefix: string, options: {wrongSection?: boolean} = {}) {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Read me').addRow(['A board paper, one sheet per question type.']);

  for (const definition of SHEETS_IN_ORDER) {
    const sheet = book.addWorksheet(definition.sheetName);
    sheet.addRow(['Section*', ...definition.columns.map((column) => column.header)]);
    for (const part of SHAPE.filter((entry) => entry.type === definition.type)) {
      for (let index = 1; index <= part.count; index += 1) {
        const row: Row = {
          ...BASE[definition.type],
          body: `${prefix} ${part.section}.${index} ${BASE[definition.type].body}`,
          ...(definition.type === 'MATCH' ? {rightItem: `${prefix} right ${index}`} : {}),
          ...(part.language ? {language: part.language} : {}),
        };
        const section =
          options.wrongSection && part.section === 'Q2' && index === 4 ? 'Q3' : part.section;
        sheet.addRow([section, ...definition.columns.map((column) => row[column.key] ?? '')]);
      }
    }
  }

  return Buffer.from((await book.xlsx.writeBuffer()) as ArrayBuffer);
}

/** A tiny valid PDF, for the "original paper" upload. */
export function tinyPdf(): Buffer {
  return Buffer.from(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
  );
}
