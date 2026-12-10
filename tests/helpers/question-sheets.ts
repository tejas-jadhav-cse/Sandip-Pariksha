import {BLUEPRINTS} from '../../prisma/seed/blueprints';
import type {ConceptRef, QuestionImportContext} from '../../lib/importers/questions';
import type {Table} from '../../lib/importers/table';
import {type FieldKey, type QuestionTypeCode, sheetFor} from '../../lib/questions/definition';

/**
 * Building question sheets for the importer tests.
 *
 * A row is written as `{body: '…', answer: '…'}` — the field keys, not column
 * positions — and this turns it into the `Table` the importer sees, with the
 * headings the generated workbook actually prints. A test that hard-coded
 * column order would pass while the template moved a column.
 */

const CONCEPTS: ConceptRef[] = [
  {
    id: 'concept-sci-1-1-1',
    code: 'SCI-1.1.1',
    name: 'The video element',
    chapterCode: 'SCI-1',
    chapterName: 'Advanced Web Designing',
    streamCode: 'SCI',
  },
  {
    id: 'concept-sci-3-2-1',
    code: 'SCI-3.2.1',
    name: 'onclick event',
    chapterCode: 'SCI-3',
    chapterName: 'Advanced JavaScript',
    streamCode: 'SCI',
  },
  {
    // The second concept the generated template's Q6 example names, so the
    // round-trip test can import the workbook exactly as it is downloaded.
    id: 'concept-sci-1-2-3',
    code: 'SCI-1.2.3',
    name: 'Scrolling and blinking text',
    chapterCode: 'SCI-1',
    chapterName: 'Advanced Web Designing',
    streamCode: 'SCI',
  },
  {
    id: 'concept-com-2-1-1',
    code: 'COM-2.1.1',
    name: 'Search engine marketing',
    chapterCode: 'COM-2',
    chapterName: 'Digital Marketing',
    streamCode: 'COM',
  },
];

export const CONTEXT: QuestionImportContext = {
  concepts: new Map(CONCEPTS.map((concept) => [concept.code, concept])),
  blueprints: BLUEPRINTS,
};

/** The same context with an images ZIP alongside. */
export function contextWithImages(names: string[]): QuestionImportContext {
  return {...CONTEXT, imageNames: names};
}

export type Row = Partial<Record<FieldKey, string>>;

/** One sheet of the workbook, headed exactly as the template heads it. */
export function sheet(type: QuestionTypeCode, rows: Row[]): Table {
  const definition = sheetFor(type);
  const headers = definition.columns.map((column) => column.header);

  return {
    headers,
    rows: rows.map((row) => definition.columns.map((column) => row[column.key] ?? '')),
    rowNumbers: rows.map((_, index) => index + 2),
  };
}

/** A whole workbook from one or more sheets. */
export function workbook(sheets: Partial<Record<QuestionTypeCode, Row[]>>): Record<string, Table> {
  const out: Record<string, Table> = {};
  for (const [type, rows] of Object.entries(sheets)) {
    out[sheetFor(type as QuestionTypeCode).sheetName] = sheet(type as QuestionTypeCode, rows ?? []);
  }
  return out;
}

/** A row of each type that the importer should accept as it stands. */
export const GOOD: Record<QuestionTypeCode, Row> = {
  FIB: {
    conceptCode: 'SCI-3.2.1',
    body: 'The ____ attribute runs a function when the user clicks an element.',
    answer: 'onclick',
    acceptedAnswers: 'onClick',
  },
  TF: {
    conceptCode: 'SCI-3.2.1',
    body: 'An external JavaScript file is linked with the src attribute.',
    answer: 'True',
  },
  MCQ1: {
    conceptCode: 'SCI-1.1.1',
    body: 'Which tag embeds a video?',
    optionA: '<audio>',
    optionB: '<video>',
    optionC: '<media>',
    optionD: '<embed>',
    correct: 'B',
  },
  MCQ2: {
    conceptCode: 'SCI-1.1.1',
    body: 'Which two attributes belong to the video tag?',
    optionA: 'controls',
    optionB: 'autoplay',
    optionC: 'align',
    optionD: 'bgcolor',
    optionE: 'cellpadding',
    correct: 'A,B',
  },
  MCQ3: {
    conceptCode: 'SCI-1.1.1',
    body: 'Which three are valid values of the position property?',
    optionA: 'static',
    optionB: 'relative',
    optionC: 'absolute',
    optionD: 'floating',
    optionE: 'centred',
    optionF: 'stretched',
    correct: 'A,B,C',
  },
  MATCH: {
    conceptCode: 'SCI-1.1.1',
    body: '<marquee>',
    rightItem: 'Scrolling text',
    distractors: 'Blinking text',
  },
  SHORT: {
    conceptCode: 'SCI-3.2.1',
    body: 'Explain any two benefits of an event handler.',
    modelAnswer: 'It separates behaviour from structure, and it can be reused.',
    markingPoints: 'One benefit stated — 1\nA second benefit stated — 1',
  },
  CODE: {
    conceptCode: 'SCI-1.1.1',
    body: 'Write HyperText Markup Language code for a table of three rows.',
    language: 'HTML',
    modelAnswer: '<table border="1"></table>',
    markingPoints:
      'Table tag — 1\nborder attribute — 1\nThree rows — 1\nTwo cells each — 1\nOutput matches — 1',
  },
};
