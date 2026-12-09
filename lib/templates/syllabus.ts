import ExcelJS from 'exceljs';

/**
 * The syllabus template the super admin downloads (spec §13.1).
 *
 * Built in code for the same reason as the student one: the headings here and
 * the aliases in `lib/importers/syllabus.ts` both come from this project, so a
 * change to either is a change a reviewer can read side by side.
 *
 * One row per concept. The chapter and topic repeat down the rows, which is
 * what makes the file sortable and fillable in Excel — and why the importer
 * checks that a repeated chapter keeps the same name.
 */

export const SYLLABUS_TEMPLATE_FILENAME = 'syllabus-template.xlsx';

/** Fixed, so a download does not look like a new version every time. */
const TEMPLATE_EPOCH = new Date('2026-01-01T00:00:00.000Z');

interface Column {
  header: string;
  width: number;
  note: string;
  examples: [string, string];
}

const COLUMNS: readonly Column[] = [
  {
    header: 'Standard*',
    width: 11,
    note: '11 or 12. One file carries one standard.',
    examples: ['12', '12'],
  },
  {
    header: 'Stream*',
    width: 14,
    note: 'SCI, COM or XI_COMMON. Science and Commerce are Std 12; XI_COMMON is Std 11.',
    examples: ['SCI', 'SCI'],
  },
  {header: 'Chapter no*', width: 12, note: 'A whole number: 1, 2, 3 …', examples: ['3', '3']},
  {
    header: 'Chapter name*',
    width: 30,
    note: 'Repeat it on every row of the chapter, spelled the same way each time.',
    examples: ['Advanced JavaScript', 'Advanced JavaScript'],
  },
  {
    header: 'Topic no*',
    width: 11,
    note: 'Inside the chapter: 3.1, 3.2 …',
    examples: ['3.2', '3.2'],
  },
  {
    header: 'Topic name*',
    width: 26,
    note: 'Repeat it on every row of the topic.',
    examples: ['Events', 'Events'],
  },
  {
    header: 'Concept no*',
    width: 13,
    note: 'Inside the topic: 3.2.1, 3.2.2 … Each one appears once.',
    examples: ['3.2.1', '3.2.2'],
  },
  {
    header: 'Concept name*',
    width: 30,
    note: 'What the student sees as the concept heading.',
    examples: ['onclick event', 'onload and onunload'],
  },
  {
    header: 'Concept summary',
    width: 60,
    note: 'Optional. Two to five lines, shown on the concept card and in search results.',
    examples: [
      'Runs a JavaScript function when the user clicks an element, written as an attribute on the tag.',
      'Fire when a page finishes loading and when the user leaves it.',
    ],
  },
];

const READ_ME: readonly string[] = [
  'One row per concept. The chapter and topic repeat down the rows — that is normal.',
  'There is no code column. Codes are built from the stream and the numbers: chapter SCI-3, concept SCI-3.2.1. A typed code could be wrong without anyone noticing.',
  'Columns may be in any order, and common alternative headings are understood (Ch no, Topic, Sub topic, Summary …).',
  'A chapter or topic that appears under two different spellings is reported as a problem rather than imported twice.',
  'The file is imported into a DRAFT version. Nothing changes for students until you review the tree and press Activate.',
  'Activating a version retires the one before it. Earlier versions are kept, so a past paper still knows the syllabus it was written against.',
  'Content slots (mind maps, notes, explanations) are not listed here. Every chapter and concept gets its slots automatically; faculty fill them in Syllabus content.',
];

export async function buildSyllabusTemplate(): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'IT Practice';
  workbook.created = TEMPLATE_EPOCH;
  workbook.modified = TEMPLATE_EPOCH;

  const readMe = workbook.addWorksheet('Read me');
  readMe.columns = [{width: 110}];
  readMe.addRow(['Syllabus import — how to fill this in']).font = {bold: true, size: 14};
  readMe.addRow([]);
  for (const line of READ_ME) {
    readMe.addRow([`• ${line}`]).alignment = {wrapText: true, vertical: 'top'};
  }
  readMe.addRow([]);
  readMe.addRow(['Columns']).font = {bold: true};
  for (const column of COLUMNS) {
    readMe.addRow([`${column.header}  —  ${column.note}`]).alignment = {
      wrapText: true,
      vertical: 'top',
    };
  }

  const sheet = workbook.addWorksheet('Syllabus');
  sheet.columns = COLUMNS.map((column) => ({width: column.width}));

  const header = sheet.addRow(COLUMNS.map((column) => column.header));
  header.font = {bold: true};
  header.alignment = {vertical: 'middle'};
  sheet.views = [{state: 'frozen', ySplit: 1}];

  // Two example rows, not one: the point being made is that the chapter and
  // topic repeat while the concept changes, and one row cannot show that.
  for (const index of [0, 1] as const) {
    const row = sheet.addRow(COLUMNS.map((column) => column.examples[index]));
    row.font = {italic: true, color: {argb: 'FF757575'}};
    row.alignment = {vertical: 'top', wrapText: true};
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
