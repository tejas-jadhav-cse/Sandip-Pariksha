import ExcelJS from 'exceljs';
import {SHEETS_IN_ORDER, type SheetDef} from '../questions/definition';

/**
 * The question-bank workbook faculty download (spec §13.2).
 *
 * Generated from `lib/questions/definition.ts` — the same definition the
 * importer validates against — so a heading and the alias that reads it cannot
 * drift apart. That is not a hypothetical: M3's student template and importer
 * were written twice and the round trip broke (D-39).
 *
 * One sheet per question type, in paper order, behind a "Read me" sheet.
 */

export const QUESTION_TEMPLATE_FILENAME = 'question-bank-template.xlsx';

/** Fixed, so a download does not look like a new version every time. */
const TEMPLATE_EPOCH = new Date('2026-01-01T00:00:00.000Z');

const READ_ME: readonly string[] = [
  'One sheet per question type. Fill the sheets you have questions for and leave the rest empty — an empty sheet is skipped, not an error.',
  'Q6 is different: one row per PAIR, not one row per question. The paper engine builds the single "match the following" question out of four pairs, one from each chapter the blueprint names, and adds a spare right-hand item.',
  'Q6 and Q8 have no Question column. The left item and the task take its place.',
  'Concept code is the code from the live syllabus, such as SCI-3.2.1. Download it from Syllabus and blueprints if you are not sure.',
  'Marks are not a column. A question is worth whatever the board paper gives its section, which the blueprint holds.',
  'Write answers the way the board expects them: <form> not form, 6 not six, .jpg not jpg, # not hash, alt+p not alt p. Capital and small letters never matter.',
  'A short form is only accepted if you put it in "Accepted answers". "HTML" does not score for "Hyper Text Markup Language" on its own.',
  'For a picture, write ![](diagram.png) inside the question text and upload a .zip of the images with the workbook.',
  'Everything imports as a DRAFT. Nothing reaches a student until you approve it on the Question bank screen.',
  'Columns may be in any order, and the common alternative headings are understood.',
];

export async function buildQuestionTemplate(): Promise<Uint8Array> {
  return build(false);
}

export const PAPER_TEMPLATE_FILENAME = 'paper-template.xlsx';

/**
 * The same workbook with a Section column in front of every sheet, for a
 * model paper or PYQ uploaded on the Papers screen (D-126).
 */
export async function buildPaperTemplate(): Promise<Uint8Array> {
  return build(true);
}

/** The Section each sheet's example row shows. */
const EXAMPLE_SECTION: Record<string, string> = {
  FIB: 'Q1',
  TF: 'Q2',
  MCQ1: 'Q3',
  MCQ2: 'Q4',
  MCQ3: 'Q5',
  MATCH: 'Q6',
  SHORT: 'Q7',
  CODE: 'Q8A',
};

const PAPER_READ_ME: readonly string[] = [
  'This is the question bank workbook with one more column, Section, in front of every sheet. It says where the question sits in the paper: Q1 to Q7, or Q8A or Q8B for the two code parts.',
  'A section holds one kind of question: Q1 fill in the blanks, Q2 true or false, Q3 one correct, Q4 two correct, Q5 three correct, Q6 match pairs, Q7 short answers, Q8A and Q8B code. A row whose Section does not match its sheet is refused.',
  'The paper must fill the blueprint exactly: Q1–Q4 ten each, Q5 two, Q6 four pairs, Q7 eight, Q8A and Q8B two options each.',
  'Title, type, year and duration are typed on the upload screen, not here. Marks always come from the blueprint.',
];

async function build(withSection: boolean): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'IT Practice';
  workbook.created = TEMPLATE_EPOCH;
  workbook.modified = TEMPLATE_EPOCH;

  addReadMe(workbook, withSection);
  for (const sheet of SHEETS_IN_ORDER) addSheet(workbook, sheet, withSection);

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

function addReadMe(workbook: ExcelJS.Workbook, withSection: boolean): void {
  const readMe = workbook.addWorksheet('Read me');
  readMe.columns = [{width: 120}];

  readMe.addRow([
    withSection
      ? 'Model paper or PYQ — how to fill this in'
      : 'Question bank — how to fill this in',
  ]).font = {bold: true, size: 14};
  readMe.addRow([]);
  for (const line of withSection ? [...PAPER_READ_ME, ...READ_ME] : READ_ME) {
    readMe.addRow([`• ${line}`]).alignment = {wrapText: true, vertical: 'top'};
  }

  for (const sheet of SHEETS_IN_ORDER) {
    readMe.addRow([]);
    readMe.addRow([`${sheet.sheetName}  —  ${sheet.title}`]).font = {bold: true};
    for (const column of sheet.columns) {
      if (column.note === '') continue;
      readMe.addRow([`    ${column.header}  —  ${column.note}`]).alignment = {
        wrapText: true,
        vertical: 'top',
      };
    }
  }
}

function addSheet(workbook: ExcelJS.Workbook, definition: SheetDef, withSection: boolean): void {
  const sheet = workbook.addWorksheet(definition.sheetName);
  const lead = withSection ? [EXAMPLE_SECTION[definition.type] ?? ''] : [];
  sheet.columns = [
    ...(withSection ? [{width: 10}] : []),
    ...definition.columns.map((column) => ({width: column.width})),
  ];

  const header = sheet.addRow([
    ...(withSection ? ['Section*'] : []),
    ...definition.columns.map((column) => column.header),
  ]);
  header.font = {bold: true};
  header.alignment = {vertical: 'middle'};
  sheet.views = [{state: 'frozen', ySplit: 1}];

  // One greyed example row, so the shape of a filled row is visible without
  // anyone having to read the sheet alongside the Read me. It is italic and
  // grey because it is meant to be typed over, not kept.
  const example = sheet.addRow([...lead, ...definition.columns.map((column) => column.example)]);
  example.font = {italic: true, color: {argb: 'FF757575'}};
  example.alignment = {vertical: 'top', wrapText: true};

  // Q6 needs two rows to make its point: the pairs are the rows.
  if (definition.type === 'MATCH') {
    const second = sheet.addRow([
      ...lead,
      ...definition.columns.map((column) => {
        switch (column.key) {
          case 'conceptCode':
            return 'SCI-1.2.3';
          case 'difficulty':
            return 'Medium';
          case 'source':
            return 'Faculty';
          case 'body':
            return '<marquee direction>';
          case 'rightItem':
            return 'Which way the text moves';
          default:
            return '';
        }
      }),
    ]);
    second.font = {italic: true, color: {argb: 'FF757575'}};
    second.alignment = {vertical: 'top', wrapText: true};
  }
}
