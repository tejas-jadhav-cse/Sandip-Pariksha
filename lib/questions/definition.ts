/**
 * What a question of each type is made of (spec §13.2).
 *
 * One definition, three consumers: the downloadable workbook is generated from
 * it, the importer validates against it, and the single-question editor renders
 * its fields from it. M3 shipped a template whose headings and importer aliases
 * were written twice, and they drifted; this file is the answer to that.
 *
 * Deliberately free of `@prisma/client` and of anything that touches the
 * database, because the editor is a client component and would otherwise pull
 * Prisma's typings — and, with a careless bundler, its runtime — into the
 * browser. The string unions below are checked against the enums where the
 * server uses them.
 */

export const QUESTION_TYPES = [
  'FIB',
  'TF',
  'MCQ1',
  'MCQ2',
  'MCQ3',
  'MATCH',
  'SHORT',
  'CODE',
] as const;

export type QuestionTypeCode = (typeof QUESTION_TYPES)[number];

export const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
export type OptionLetter = (typeof OPTION_LETTERS)[number];

export type FieldKey =
  // Common to every sheet
  | 'conceptCode'
  | 'difficulty'
  | 'source'
  | 'pyqYear'
  /** The question text. Headed "Left item*" on Q6 and "Task*" on Q8. */
  | 'body'
  | 'explanation'
  // FIB
  | 'answer'
  | 'acceptedAnswers'
  // MCQ
  | 'optionA'
  | 'optionB'
  | 'optionC'
  | 'optionD'
  | 'optionE'
  | 'optionF'
  | 'correct'
  // MATCH
  | 'rightItem'
  | 'distractors'
  // SHORT and CODE
  | 'modelAnswer'
  | 'markingPoints'
  | 'language';

export interface ColumnDef {
  key: FieldKey;
  /** Exactly what the generated template prints, asterisk and all. */
  header: string;
  /** Other spellings the importer accepts, before normalising. */
  aliases: readonly string[];
  required: boolean;
  /** Column width in the workbook. */
  width: number;
  /** One line on the "Read me" sheet. */
  note: string;
  example: string;
  /** Several lines inside one cell (accepted answers, marking points…). */
  multiline?: boolean;
}

export interface SheetDef {
  type: QuestionTypeCode;
  /** The workbook's sheet name, which the importer looks for by name. */
  sheetName: string;
  /** "Q4 · Multiple choice, two correct answers" — headings, not parsing. */
  title: string;
  /** How many options the sheet offers, and how many must be filled. */
  options?: {required: number; max: number};
  /** How many letters `Correct*` must name. */
  correctCount?: number;
  columns: readonly ColumnDef[];
}

// ---------------------------------------------------------------------------
// Common columns
// ---------------------------------------------------------------------------

const CONCEPT_CODE: ColumnDef = {
  key: 'conceptCode',
  header: 'Concept code*',
  aliases: ['concept', 'concept code', 'code', 'concept no'],
  required: true,
  width: 16,
  note: 'The code from the syllabus, such as SCI-3.2.1. It has to exist in the live syllabus.',
  example: 'SCI-3.2.1',
};

const DIFFICULTY: ColumnDef = {
  key: 'difficulty',
  header: 'Difficulty',
  aliases: ['difficulty', 'level'],
  required: false,
  width: 12,
  note: 'Easy, Medium or Hard. Papers are generated to a difficulty mix, so fill it in; left blank it is Medium.',
  example: 'Medium',
};

const SOURCE: ColumnDef = {
  key: 'source',
  header: 'Source',
  aliases: ['source', 'from'],
  required: false,
  width: 14,
  note: 'Faculty, PYQ, Model paper or Textbook. Left blank it is Faculty.',
  example: 'Faculty',
};

const PYQ_YEAR: ColumnDef = {
  key: 'pyqYear',
  header: 'PYQ year',
  aliases: ['pyq year', 'year', 'exam'],
  required: false,
  width: 14,
  note: 'For a past question: the sitting it came from, such as March 2025.',
  example: '',
};

const EXPLANATION: ColumnDef = {
  key: 'explanation',
  header: 'Explanation',
  aliases: ['explanation', 'reason', 'why'],
  required: false,
  width: 44,
  note: 'Shown to the student after the paper is checked. Optional but worth writing.',
  example: 'The onclick attribute names the function to run when the element is clicked.',
};

function questionColumn(note: string, example: string): ColumnDef {
  return {
    key: 'body',
    header: 'Question*',
    aliases: ['question', 'question text', 'statement', 'text'],
    required: true,
    width: 58,
    note,
    example,
  };
}

/** `Concept code | Difficulty | Source | PYQ year | <question>` — in that order. */
function lead(question: ColumnDef): ColumnDef[] {
  return [CONCEPT_CODE, DIFFICULTY, SOURCE, PYQ_YEAR, question];
}

function option(letter: OptionLetter, required: boolean, example: string): ColumnDef {
  return {
    key: `option${letter}` as FieldKey,
    header: `Option ${letter}${required ? '*' : ''}`,
    aliases: [`option ${letter}`, letter.toLowerCase()],
    required,
    width: 26,
    note:
      letter === 'A'
        ? 'The options as the student will read them. Do not number them — the exam screen does.'
        : '',
    example,
  };
}

function correct(count: number, example: string): ColumnDef {
  return {
    key: 'correct',
    header: `Correct* (${count === 1 ? 'one letter' : `${count === 2 ? 'two' : 'three'} letters`})`,
    aliases: ['correct', 'answer', 'correct option', 'correct options', 'key'],
    required: true,
    width: 18,
    note:
      count === 1
        ? 'One letter: B.'
        : `${count} letters separated by commas: ${example}. Order does not matter.`,
    example,
  };
}

/**
 * The rubric column.
 *
 * No number in the note: Q7 and Q8 are worth what the stream's blueprint says
 * they are worth, and printing "2" here would be the one place in the project
 * that hard-codes it (spec §0.3). The importer knows the number and says it
 * when a scheme does not reach it.
 */
const markingPoints = (example: string): ColumnDef => ({
  key: 'markingPoints',
  header: 'Marking points*',
  aliases: ['marking points', 'marking scheme', 'points', 'rubric'],
  required: true,
  width: 50,
  multiline: true,
  note: 'One point per line, each written "what earns it — marks". They have to add up to what the paper gives this question; the importer says the number if they do not.',
  example,
});

// ---------------------------------------------------------------------------
// The eight sheets
// ---------------------------------------------------------------------------

const FIB: SheetDef = {
  type: 'FIB',
  sheetName: 'Q1_FIB',
  title: 'Q1 · Fill in the blanks',
  columns: [
    ...lead(
      questionColumn(
        'Write the blank as four underscores: ____ . One blank per question.',
        'The ____ attribute runs a function when the user clicks an element.',
      ),
    ),
    {
      key: 'answer',
      header: 'Answer*',
      aliases: ['answer', 'correct answer', 'key'],
      required: true,
      width: 22,
      note: 'Exactly as the board expects it: <form> not form, 6 not six, .jpg not jpg, alt+p not alt p.',
      example: 'onclick',
    },
    {
      key: 'acceptedAnswers',
      header: 'Accepted answers',
      aliases: ['accepted answers', 'also accept', 'alternatives', 'other answers'],
      required: false,
      width: 30,
      multiline: true,
      note: 'One per line. Anything else that should score full marks — a short form, a spelling. Case never matters.',
      example: 'onClick',
    },
    EXPLANATION,
  ],
};

const TF: SheetDef = {
  type: 'TF',
  sheetName: 'Q2_TF',
  title: 'Q2 · State true or false',
  columns: [
    ...lead(
      questionColumn(
        'A statement, not a question.',
        'An external JavaScript file is linked with the src attribute of the script tag.',
      ),
    ),
    {
      key: 'answer',
      header: 'Answer* (True/False)',
      aliases: ['answer', 'true false', 'answer true false', 'key'],
      required: true,
      width: 20,
      note: 'True or False. T and F are accepted.',
      example: 'True',
    },
    EXPLANATION,
  ],
};

const MCQ1: SheetDef = {
  type: 'MCQ1',
  sheetName: 'Q3_MCQ1',
  title: 'Q3 · Multiple choice, one correct answer',
  options: {required: 4, max: 4},
  correctCount: 1,
  columns: [
    ...lead(
      questionColumn('One correct option out of four.', 'Which tag embeds a video in a page?'),
    ),
    option('A', true, '<audio>'),
    option('B', true, '<video>'),
    option('C', true, '<media>'),
    option('D', true, '<embed>'),
    correct(1, 'B'),
    EXPLANATION,
  ],
};

const MCQ2: SheetDef = {
  type: 'MCQ2',
  sheetName: 'Q4_MCQ2',
  title: 'Q4 · Multiple choice, two correct answers',
  options: {required: 5, max: 6},
  correctCount: 2,
  columns: [
    ...lead(
      questionColumn(
        'Two correct options. Five are needed; a sixth is optional.',
        'Which two attributes belong to the video tag?',
      ),
    ),
    option('A', true, 'controls'),
    option('B', true, 'autoplay'),
    option('C', true, 'align'),
    option('D', true, 'bgcolor'),
    option('E', true, 'cellpadding'),
    option('F', false, ''),
    correct(2, 'A,B'),
    EXPLANATION,
  ],
};

const MCQ3: SheetDef = {
  type: 'MCQ3',
  sheetName: 'Q5_MCQ3',
  title: 'Q5 · Multiple choice, three correct answers',
  options: {required: 6, max: 6},
  correctCount: 3,
  columns: [
    ...lead(
      questionColumn(
        'Three correct options out of six.',
        'Which three are valid values of the position property?',
      ),
    ),
    option('A', true, 'static'),
    option('B', true, 'relative'),
    option('C', true, 'absolute'),
    option('D', true, 'floating'),
    option('E', true, 'centred'),
    option('F', true, 'stretched'),
    correct(3, 'A,B,C'),
    EXPLANATION,
  ],
};

/**
 * Q6 is the one sheet that is not one row per question (D-16).
 *
 * A bank item is a single pair worth one mark; the paper engine assembles four
 * of them — one per chapter, as the blueprint's Q6 cells say — into the one
 * match question the board prints, and adds a distractor so the right column is
 * longer than the left. So the sheet asks for pairs and the `Question*` column
 * is replaced by `Left item*`.
 */
const MATCH: SheetDef = {
  type: 'MATCH',
  sheetName: 'Q6_MATCH',
  title: 'Q6 · Match the following — one row per pair',
  columns: [
    ...lead({
      key: 'body',
      header: 'Left item*',
      aliases: ['left item', 'left', 'column a', 'group a'],
      required: true,
      width: 34,
      note: 'One pair per row. The left item takes the place of the Question column on this sheet.',
      example: '<marquee>',
    }),
    {
      key: 'rightItem',
      header: 'Right item*',
      aliases: ['right item', 'right', 'column b', 'group b', 'match', 'answer'],
      required: true,
      width: 34,
      note: 'What it matches.',
      example: 'Scrolling text',
    },
    {
      key: 'distractors',
      header: 'Distractor right items',
      aliases: ['distractor right items', 'distractors', 'extra right items', 'wrong matches'],
      required: false,
      width: 34,
      multiline: true,
      note: 'Optional, one per line. Extra right-column items this pair brings with it, so the right column is longer than the left.',
      example: 'Blinking text',
    },
    EXPLANATION,
  ],
};

const SHORT: SheetDef = {
  type: 'SHORT',
  sheetName: 'Q7_SHORT',
  title: 'Q7 · Answer briefly — checked by hand',
  columns: [
    ...lead(
      questionColumn(
        'A two-mark question. Faculty check these by hand after the paper.',
        'Explain any two benefits of Search Engine Optimization.',
      ),
    ),
    {
      key: 'modelAnswer',
      header: 'Model answer*',
      aliases: ['model answer', 'answer', 'expected answer', 'ideal answer'],
      required: true,
      width: 56,
      multiline: true,
      note: 'What a full-mark answer says. Shown beside the student’s answer while checking.',
      example:
        'SEO brings more visitors without paying for advertising, and it builds trust because people click the first results.',
    },
    markingPoints('Any one benefit stated — 1\nA second, different benefit stated — 1'),
    EXPLANATION,
  ],
};

const CODE: SheetDef = {
  type: 'CODE',
  sheetName: 'Q8_CODE',
  title: 'Q8 · Write a program — checked by hand',
  columns: [
    ...lead({
      key: 'body',
      header: 'Task*',
      aliases: ['task', 'question', 'program', 'write a program', 'statement'],
      required: true,
      width: 58,
      note: 'What the student has to write. The task takes the place of the Question column on this sheet.',
      example:
        'Write HyperText Markup Language code to make a table of three rows and two columns with a border.',
    }),
    {
      key: 'language',
      header: 'Language* (HTML/JS)',
      aliases: ['language', 'lang'],
      required: true,
      width: 18,
      note: 'HTML or JS. Science papers ask for JavaScript in Q8B; Commerce asks for HyperText Markup Language in both parts.',
      example: 'HTML',
    },
    {
      key: 'modelAnswer',
      header: 'Model solution*',
      aliases: ['model solution', 'model answer', 'solution', 'answer', 'code'],
      required: true,
      width: 56,
      multiline: true,
      note: 'A complete program that would score full marks.',
      example: '<table border="1">\n  <tr><td></td><td></td></tr>\n</table>',
    },
    markingPoints(
      'Table tag opened and closed — 1\nborder attribute set — 1\nThree row tags — 1\nTwo cells in each row — 1\nOutput matches the task — 1',
    ),
    EXPLANATION,
  ],
};

export const SHEETS: Record<QuestionTypeCode, SheetDef> = {
  FIB,
  TF,
  MCQ1,
  MCQ2,
  MCQ3,
  MATCH,
  SHORT,
  CODE,
};

/** In paper order — Q1 first, Q8 last — which is how the workbook is built. */
export const SHEETS_IN_ORDER: readonly SheetDef[] = QUESTION_TYPES.map((type) => SHEETS[type]);

export function sheetFor(type: QuestionTypeCode): SheetDef {
  return SHEETS[type];
}

/** The type a sheet name belongs to, matched loosely so "q4" finds Q4_MCQ2. */
export function typeForSheetName(name: string): QuestionTypeCode | null {
  const wanted = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  for (const sheet of SHEETS_IN_ORDER) {
    const canonical = sheet.sheetName.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (canonical === wanted) return sheet.type;
    if (wanted === sheet.type.toLowerCase()) return sheet.type;
  }
  return null;
}

/** Option columns among these, in letter order. */
export function optionColumns(columns: readonly ColumnDef[]): ColumnDef[] {
  return columns.filter((column) => column.key.startsWith('option'));
}

export function columnFor(sheet: SheetDef, key: FieldKey): ColumnDef | undefined {
  return sheet.columns.find((column) => column.key === key);
}

/** Difficulty words a file may use, mapped to the enum. */
export const DIFFICULTY_WORDS: Record<string, 'EASY' | 'MEDIUM' | 'HARD'> = {
  easy: 'EASY',
  simple: 'EASY',
  medium: 'MEDIUM',
  moderate: 'MEDIUM',
  average: 'MEDIUM',
  hard: 'HARD',
  difficult: 'HARD',
};

/** Source words a file may use, mapped to the enum. */
export const SOURCE_WORDS: Record<string, 'FACULTY' | 'PYQ' | 'MODEL_PAPER' | 'TEXTBOOK'> = {
  faculty: 'FACULTY',
  teacher: 'FACULTY',
  own: 'FACULTY',
  pyq: 'PYQ',
  'past paper': 'PYQ',
  'previous year': 'PYQ',
  'board paper': 'PYQ',
  'model paper': 'MODEL_PAPER',
  model: 'MODEL_PAPER',
  textbook: 'TEXTBOOK',
  book: 'TEXTBOOK',
};
