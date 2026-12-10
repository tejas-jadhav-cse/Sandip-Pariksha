import type {Blueprint} from '../engine/blueprint';
import {
  type ColumnDef,
  type FieldKey,
  type QuestionTypeCode,
  OPTION_LETTERS,
  DIFFICULTY_WORDS,
  SOURCE_WORDS,
  SHEETS_IN_ORDER,
  optionColumns,
  sheetFor,
  typeForSheetName,
} from '../questions/definition';
import {marksForType} from '../questions/sections';
import {normaliseHeader} from './students';
import type {Table} from './table';

/**
 * The question bank from a faculty workbook (spec §13.2).
 *
 * Pure: sheets in, a description of what would happen out. Nothing is written
 * here, so the preview screen shows exactly what Import will do — including the
 * rows it will leave behind and why.
 *
 * Every rule below is one a teacher can break while typing two hundred
 * questions at eleven at night, and every one of them produces a sentence with
 * the Excel row number in it. A question that imports with a quietly wrong
 * answer key is worse than one that does not import at all: the first a student
 * meets in an exam, the second a teacher meets on this screen.
 */

export type DifficultyCode = 'EASY' | 'MEDIUM' | 'HARD';
export type SourceCode = 'FACULTY' | 'PYQ' | 'MODEL_PAPER' | 'TEXTBOOK';

/** One concept, as the syllabus has it. */
export interface ConceptRef {
  id: string;
  code: string;
  name: string;
  chapterCode: string;
  chapterName: string;
  streamCode: string;
}

export interface QuestionImportContext {
  /** Concepts of the live syllabus, keyed by their code in upper case. */
  concepts: ReadonlyMap<string, ConceptRef>;
  /** Stream code → the blueprint that says what a question is worth. */
  blueprints: Readonly<Record<string, Blueprint>>;
  /** File names inside the images ZIP, if one was uploaded. */
  imageNames?: readonly string[];
}

/** A question the import would create. */
export interface DraftQuestion {
  sheetName: string;
  rowNumber: number;
  type: QuestionTypeCode;
  conceptId: string;
  conceptCode: string;
  conceptName: string;
  chapterCode: string;
  streamCode: string;
  body: string;
  /** MCQ: the options in order. MATCH: `{distractors}`. Otherwise null. */
  options: string[] | {distractors: string[]} | null;
  /** FIB: the answer. TF: a boolean. MCQ: index or indexes. MATCH: the right item. */
  answerKey: string | boolean | number | number[] | null;
  acceptedAnswers: string[];
  modelAnswer: string | null;
  markingPoints: string[];
  marks: number;
  codeLanguage: string | null;
  difficulty: DifficultyCode;
  source: SourceCode;
  pyqYear: string | null;
  explanation: string | null;
  /** Image file names the body refers to, in `![](name)` order. */
  images: string[];
}

export interface QuestionRowProblem {
  sheetName: string;
  rowNumber: number;
  conceptCode: string | null;
  /** The first few words of the question, so the row is recognisable. */
  preview: string | null;
  problems: string[];
}

export interface QuestionSheetSummary {
  sheetName: string;
  type: QuestionTypeCode;
  totalRows: number;
  ready: number;
  errors: number;
  /** Required headings this sheet does not have at all. */
  missingColumns: string[];
}

export interface QuestionPreview {
  totalRows: number;
  questions: DraftQuestion[];
  errors: QuestionRowProblem[];
  sheets: QuestionSheetSummary[];
  /** Sheets in the file that are not question sheets — named, never silent. */
  ignoredSheets: string[];
  images: {used: string[]; missing: string[]; unused: string[]};
  counts: Record<QuestionTypeCode, number>;
}

/** `![](diagram.png)` — the one image syntax the bodies use (§13.2). */
const IMAGE_PATTERN = /!\[[^\]]*\]\(([^)\s]+)\)/g;

/** Sheet names our generated templates use for instructions, not data. */
const INSTRUCTION_SHEETS = ['read me', 'readme', 'instructions', 'how to fill this in'];

function isInstructionSheet(name: string): boolean {
  return INSTRUCTION_SHEETS.includes(normaliseHeader(name));
}

export function imagesIn(body: string): string[] {
  const names: string[] = [];
  for (const match of body.matchAll(IMAGE_PATTERN)) {
    const name = match[1];
    if (name) names.push(name);
  }
  return names;
}

// ---------------------------------------------------------------------------
// The preview
// ---------------------------------------------------------------------------

export function buildQuestionPreview(
  sheets: Readonly<Record<string, Table>>,
  context: QuestionImportContext,
): QuestionPreview {
  const questions: DraftQuestion[] = [];
  const errors: QuestionRowProblem[] = [];
  const summaries: QuestionSheetSummary[] = [];
  const ignoredSheets: string[] = [];
  const seen = new Map<string, {sheetName: string; rowNumber: number}>();

  let totalRows = 0;

  for (const [sheetName, table] of Object.entries(sheets)) {
    const type = typeForSheetName(sheetName);
    if (!type) {
      // Our own templates open on a "Read me" sheet full of prose, which is
      // not a sheet anybody typed questions into. Any other unknown sheet is
      // named: a teacher who typed into the wrong place should be told rather
      // than have their afternoon's work silently skipped.
      if (!isInstructionSheet(sheetName) && table.rows.length > 0) ignoredSheets.push(sheetName);
      continue;
    }

    const definition = sheetFor(type);
    const columns = resolveColumns(definition.columns, table.headers);
    const missingColumns = definition.columns
      .filter((column) => column.required && !columns.has(column.key))
      .map((column) => column.header);

    totalRows += table.rows.length;

    if (table.rows.length === 0) {
      summaries.push({sheetName, type, totalRows: 0, ready: 0, errors: 0, missingColumns: []});
      continue;
    }

    if (missingColumns.length > 0) {
      // One row cannot be good if a whole column is absent; say it once rather
      // than on every line of a two-hundred-row sheet.
      summaries.push({
        sheetName,
        type,
        totalRows: table.rows.length,
        ready: 0,
        errors: table.rows.length,
        missingColumns,
      });
      continue;
    }

    let ready = 0;
    let bad = 0;

    table.rows.forEach((cells, index) => {
      const rowNumber = table.rowNumbers[index] ?? index + 2;
      const value = (key: FieldKey): string => {
        const at = columns.get(key);
        return at === undefined ? '' : (cells[at] ?? '').trim();
      };

      // A row where every cell is blank is the gap a teacher leaves between
      // chapters, not a question they forgot to finish.
      if (definition.columns.every((column) => value(column.key) === '')) return;

      const outcome = buildRow({
        sheetName,
        rowNumber,
        type,
        value,
        context,
        seen,
      });

      if (outcome.ok) {
        questions.push(outcome.question);
        ready += 1;
      } else {
        errors.push(outcome.problem);
        bad += 1;
      }
    });

    summaries.push({
      sheetName,
      type,
      totalRows: table.rows.length,
      ready,
      errors: bad,
      missingColumns: [],
    });
  }

  return {
    totalRows,
    questions,
    errors,
    sheets: sortSheets(summaries),
    ignoredSheets,
    images: imageReport(questions, context.imageNames),
    counts: countByType(questions),
  };
}

// ---------------------------------------------------------------------------
// One row
// ---------------------------------------------------------------------------

type RowOutcome = {ok: true; question: DraftQuestion} | {ok: false; problem: QuestionRowProblem};

function buildRow(input: {
  sheetName: string;
  rowNumber: number;
  type: QuestionTypeCode;
  value: (key: FieldKey) => string;
  context: QuestionImportContext;
  seen: Map<string, {sheetName: string; rowNumber: number}>;
}): RowOutcome {
  const {sheetName, rowNumber, type, value, context, seen} = input;
  const definition = sheetFor(type);
  const problems: string[] = [];

  const conceptCode = value('conceptCode').toUpperCase();
  const body = value('body');
  const bodyLabel =
    definition.columns.find((column) => column.key === 'body')?.header ?? 'Question';

  for (const column of definition.columns) {
    if (column.required && value(column.key) === '') {
      problems.push(`${label(column)} is missing`);
    }
  }

  const concept = conceptCode === '' ? undefined : context.concepts.get(conceptCode);
  if (conceptCode !== '' && !concept) {
    problems.push(`Concept code “${conceptCode}” is not in the live syllabus`);
  }

  const blueprint = concept ? context.blueprints[concept.streamCode] : undefined;
  if (concept && !blueprint) {
    problems.push(`${concept.streamCode} has no blueprint yet, so a question's marks are unknown`);
  }

  const difficulty = readDifficulty(value('difficulty'), problems);
  const source = readSource(value('source'), problems);

  // Per-type answer shape.
  let options: DraftQuestion['options'] = null;
  let answerKey: DraftQuestion['answerKey'] = null;
  let acceptedAnswers: string[] = [];
  let modelAnswer: string | null = null;
  let markingPoints: string[] = [];
  let codeLanguage: string | null = null;

  switch (type) {
    case 'FIB': {
      answerKey = value('answer');
      acceptedAnswers = lines(value('acceptedAnswers'));
      if (body !== '' && !body.includes('__')) {
        problems.push('The question has no blank in it — write the blank as ____');
      }
      break;
    }

    case 'TF': {
      const truth = readBoolean(value('answer'));
      if (value('answer') !== '' && truth === null) {
        problems.push(`Answer is “${value('answer')}”; write True or False`);
      }
      answerKey = truth;
      break;
    }

    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3': {
      const picked = readOptions(definition.columns, value, problems);
      options = picked.options;
      answerKey = readCorrect(type, value('correct'), picked, problems);
      break;
    }

    case 'MATCH': {
      answerKey = value('rightItem');
      const distractors = lines(value('distractors'));
      options = distractors.length > 0 ? {distractors} : null;
      break;
    }

    case 'SHORT':
    case 'CODE': {
      modelAnswer = value('modelAnswer') || null;
      if (type === 'CODE') {
        codeLanguage = readLanguage(value('language'));
        if (value('language') !== '' && codeLanguage === null) {
          problems.push(`Language is “${value('language')}”; write HTML or JS`);
        }
      }
      markingPoints = lines(value('markingPoints'));
      checkMarkingPoints({markingPoints, blueprint, type, codeLanguage, problems});
      break;
    }

    default: {
      const unreachable: never = type;
      throw new Error(`Unknown question type: ${String(unreachable)}`);
    }
  }

  // Marks come from the blueprint, never from the file (spec §0.3).
  const marks = blueprint ? marksForType(blueprint, type, codeLanguage) : null;
  if (blueprint && marks === null) {
    problems.push(`The blueprint does not describe the section ${type} questions go in`);
  }

  // The same question typed twice is the commonest way a bank fills with
  // duplicates, and a paper that draws both reads as a mistake to a student.
  if (concept && body !== '') {
    const key = `${concept.code}|${type}|${normaliseHeader(body)}`;
    const earlier = seen.get(key);
    if (earlier) {
      problems.push(
        earlier.sheetName === sheetName
          ? `The same ${bodyLabel.replace('*', '').toLowerCase()} is already on row ${earlier.rowNumber}`
          : `The same question is already on ${earlier.sheetName} row ${earlier.rowNumber}`,
      );
    } else {
      seen.set(key, {sheetName, rowNumber});
    }
  }

  if (problems.length > 0 || !concept || marks === null) {
    return {
      ok: false,
      problem: {
        sheetName,
        rowNumber,
        conceptCode: conceptCode || null,
        preview: body ? shorten(body) : null,
        problems: problems.length > 0 ? problems : ['The row could not be read'],
      },
    };
  }

  return {
    ok: true,
    question: {
      sheetName,
      rowNumber,
      type,
      conceptId: concept.id,
      conceptCode: concept.code,
      conceptName: concept.name,
      chapterCode: concept.chapterCode,
      streamCode: concept.streamCode,
      body,
      options,
      answerKey,
      acceptedAnswers,
      modelAnswer,
      markingPoints,
      marks,
      codeLanguage,
      difficulty,
      source,
      pyqYear: value('pyqYear') || null,
      explanation: value('explanation') || null,
      images: imagesIn(body),
    },
  };
}

// ---------------------------------------------------------------------------
// Field readers
// ---------------------------------------------------------------------------

/** FieldKey → column index in this sheet, by heading or by a known alias. */
function resolveColumns(
  definition: readonly ColumnDef[],
  headers: readonly string[],
): Map<FieldKey, number> {
  const wanted = new Map<string, FieldKey>();
  for (const column of definition) {
    wanted.set(normaliseHeader(column.header), column.key);
    for (const alias of column.aliases) wanted.set(normaliseHeader(alias), column.key);
  }

  const found = new Map<FieldKey, number>();
  headers.forEach((header, index) => {
    const key = wanted.get(normaliseHeader(header));
    // First heading wins, so a duplicated column does not shadow the real one.
    if (key && !found.has(key)) found.set(key, index);
  });
  return found;
}

function label(column: ColumnDef): string {
  return column.header
    .replace(/\*/g, '')
    .replace(/\s*\(.*\)$/, '')
    .trim();
}

/** Several values typed into one cell, one per line. */
function lines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function readBoolean(text: string): boolean | null {
  const word = text.trim().toLowerCase();
  if (['true', 't', 'yes', 'y', '1'].includes(word)) return true;
  if (['false', 'f', 'no', 'n', '0'].includes(word)) return false;
  return null;
}

function readDifficulty(text: string, problems: string[]): DifficultyCode {
  if (text === '') return 'MEDIUM';
  const found = DIFFICULTY_WORDS[normaliseHeader(text)];
  if (!found) problems.push(`Difficulty is “${text}”; write Easy, Medium or Hard`);
  return found ?? 'MEDIUM';
}

function readSource(text: string, problems: string[]): SourceCode {
  if (text === '') return 'FACULTY';
  const found = SOURCE_WORDS[normaliseHeader(text)];
  if (!found) problems.push(`Source is “${text}”; write Faculty, PYQ, Model paper or Textbook`);
  return found ?? 'FACULTY';
}

function readLanguage(text: string): string | null {
  const word = normaliseHeader(text);
  if (['html', 'hyper text markup language', 'hypertext markup language'].includes(word)) {
    return 'HTML';
  }
  if (['js', 'javascript', 'java script'].includes(word)) return 'JS';
  return null;
}

interface PickedOptions {
  options: string[];
  /** Letter → index inside `options`, for the letters that are filled. */
  indexByLetter: Map<string, number>;
}

function readOptions(
  definition: readonly ColumnDef[],
  value: (key: FieldKey) => string,
  problems: string[],
): PickedOptions {
  const options: string[] = [];
  const indexByLetter = new Map<string, number>();

  for (const column of optionColumns(definition)) {
    const letter = column.key.replace('option', '');
    const text = value(column.key);
    if (text === '') continue;
    indexByLetter.set(letter, options.length);
    options.push(text);
  }

  const duplicates = options.filter(
    (text, index) =>
      options.findIndex((other) => other.toLowerCase() === text.toLowerCase()) !== index,
  );
  for (const text of new Set(duplicates)) {
    problems.push(`Two options are both “${text}”`);
  }

  return {options, indexByLetter};
}

function readCorrect(
  type: 'MCQ1' | 'MCQ2' | 'MCQ3',
  text: string,
  picked: PickedOptions,
  problems: string[],
): number | number[] | null {
  const wanted = type === 'MCQ1' ? 1 : type === 'MCQ2' ? 2 : 3;
  if (text === '') return null;

  const letters = text
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter((part) => part !== '');

  const unknown = letters.filter(
    (letter) => !(OPTION_LETTERS as readonly string[]).includes(letter),
  );
  for (const letter of new Set(unknown)) {
    problems.push(`Correct names “${letter}”, which is not an option letter`);
  }

  const unique = [...new Set(letters)];
  if (unique.length !== letters.length) {
    problems.push('Correct names the same letter twice');
  }
  if (unique.length !== wanted) {
    problems.push(
      `Correct names ${unique.length} ${unique.length === 1 ? 'letter' : 'letters'}; a ${type} question needs ${wanted}`,
    );
  }

  const indexes: number[] = [];
  for (const letter of unique) {
    const index = picked.indexByLetter.get(letter);
    if (index === undefined) {
      if (!unknown.includes(letter))
        problems.push(`Correct names ${letter}, but Option ${letter} is empty`);
      continue;
    }
    indexes.push(index);
  }
  indexes.sort((a, b) => a - b);

  if (indexes.length !== wanted) return null;
  return type === 'MCQ1' ? (indexes[0] ?? null) : indexes;
}

/**
 * A marking point is "what earns it — marks".
 *
 * The separator may be an em dash, an en dash or a plain hyphen, and the text
 * before it may contain one, so the split is on the LAST separator followed by
 * a number.
 */
const MARKING_POINT = /^(.*?)\s*[—–-]\s*(\d+(?:[.,]\d+)?)\s*$/;

export function markingPointMarks(line: string): number | null {
  const match = MARKING_POINT.exec(line);
  if (!match?.[2]) return null;
  const marks = Number(match[2].replace(',', '.'));
  return Number.isFinite(marks) ? marks : null;
}

function checkMarkingPoints(input: {
  markingPoints: string[];
  blueprint: Blueprint | undefined;
  type: QuestionTypeCode;
  codeLanguage: string | null;
  problems: string[];
}): void {
  const {markingPoints, blueprint, type, codeLanguage, problems} = input;
  if (markingPoints.length === 0) return;

  let total = 0;
  for (const line of markingPoints) {
    const marks = markingPointMarks(line);
    if (marks === null) {
      problems.push(`Marking point “${shorten(line)}” does not end in a number of marks`);
      return;
    }
    total += marks;
  }

  const wanted = blueprint ? marksForType(blueprint, type, codeLanguage) : null;
  if (wanted !== null && Math.abs(total - wanted) > 0.001) {
    problems.push(`Marking points add up to ${round(total)}; this question is worth ${wanted}`);
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function shorten(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= 60 ? flat : `${flat.slice(0, 57)}…`;
}

// ---------------------------------------------------------------------------
// Rolling up
// ---------------------------------------------------------------------------

function sortSheets(summaries: QuestionSheetSummary[]): QuestionSheetSummary[] {
  const order = new Map(SHEETS_IN_ORDER.map((sheet, index) => [sheet.sheetName, index]));
  return [...summaries].sort(
    (a, b) => (order.get(a.sheetName) ?? 99) - (order.get(b.sheetName) ?? 99),
  );
}

function countByType(questions: DraftQuestion[]): Record<QuestionTypeCode, number> {
  const counts = Object.fromEntries(SHEETS_IN_ORDER.map((sheet) => [sheet.type, 0])) as Record<
    QuestionTypeCode,
    number
  >;
  for (const question of questions) counts[question.type] += 1;
  return counts;
}

/**
 * Which images the questions ask for, and which the ZIP actually has.
 *
 * Missing images are reported here rather than as a row problem, because a
 * teacher who forgot to attach the ZIP would otherwise see forty broken rows
 * instead of one sentence naming the file.
 */
function imageReport(
  questions: DraftQuestion[],
  provided: readonly string[] | undefined,
): QuestionPreview['images'] {
  const used = [...new Set(questions.flatMap((question) => question.images))];
  if (provided === undefined) {
    return {used, missing: used, unused: []};
  }

  const have = new Map(provided.map((name) => [baseName(name).toLowerCase(), name]));
  const missing = used.filter((name) => !have.has(baseName(name).toLowerCase()));
  const usedKeys = new Set(used.map((name) => baseName(name).toLowerCase()));
  const unused = provided.filter((name) => !usedKeys.has(baseName(name).toLowerCase()));

  return {used, missing, unused};
}

export function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}
