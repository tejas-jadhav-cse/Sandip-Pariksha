import {
  type Blueprint,
  type BlueprintSection,
  type SectionCode,
  sectionMarks,
} from '../engine/blueprint';
import {sectionsInOrder} from '../questions/sections';
import {
  type DraftQuestion,
  type QuestionImportContext,
  type QuestionPreview,
  type QuestionRowProblem,
  type QuestionSheetSummary,
  buildQuestionPreview,
} from './questions';
import {normaliseHeader} from './students';
import type {Table} from './table';

/**
 * A whole question paper from one workbook (spec §13.3).
 *
 * Used by the live-exam and model-paper builders in M9. It is here now, and
 * pure, because the interesting part is the arithmetic — does this file
 * actually make the paper the board prints? — and that is worth having tested
 * long before there is a screen to run it from.
 *
 * The question sheets are the bank's own sheets, read by the bank's importer,
 * so a file a teacher built for the bank can become a paper and the other way
 * round. This module adds the cover sheet, the OR groups on Q8, and the
 * comparison with the stream's blueprint.
 */

export const PAPER_SHEET_NAME = 'Paper';

export type PaperKindCode = 'LIVE' | 'MODEL' | 'PYQ';

const KIND_WORDS: Record<string, PaperKindCode> = {
  live: 'LIVE',
  'live exam': 'LIVE',
  model: 'MODEL',
  'model paper': 'MODEL',
  pyq: 'PYQ',
  'past paper': 'PYQ',
  'previous year': 'PYQ',
  'board paper': 'PYQ',
};

export interface PaperCover {
  title: string;
  streamCode: string;
  kind: PaperKindCode;
  durationMin: number;
  totalMarks: number;
  pyqYear: string | null;
}

/** A question with its place in the paper. */
export interface PaperItemDraft {
  question: DraftQuestion;
  section: SectionCode;
  /** 1-based within the section, in file order. */
  position: number;
  /** Q8 only: alternatives share a group (spec §7, `PaperItem.orGroup`). */
  orGroup: number | null;
}

export interface SectionCheck {
  section: SectionCode;
  /** Questions the blueprint asks this section to hold. */
  expected: number;
  found: number;
  expectedMarks: number;
  foundMarks: number;
  problems: string[];
}

export interface PaperPreview {
  cover: PaperCover | null;
  coverProblems: string[];
  items: PaperItemDraft[];
  errors: QuestionRowProblem[];
  sheets: QuestionSheetSummary[];
  sections: SectionCheck[];
  /** Marks the file actually supplies, optional OR marks excluded. */
  totalMarks: number;
  ok: boolean;
}

export interface PaperImportContext extends QuestionImportContext {
  /** Stream code → blueprint, the same map the bank importer takes. */
  blueprints: Readonly<Record<string, Blueprint>>;
}

// ---------------------------------------------------------------------------
// The cover sheet
// ---------------------------------------------------------------------------

const COVER_FIELDS = ['title', 'stream', 'kind', 'duration', 'totalMarks', 'pyqYear'] as const;
type CoverField = (typeof COVER_FIELDS)[number];

const COVER_ALIASES: Record<CoverField, readonly string[]> = {
  title: ['title', 'paper title', 'name'],
  stream: ['stream', 'stream code', 'course'],
  kind: ['kind', 'type', 'paper type'],
  duration: ['duration min', 'duration', 'duration minutes', 'minutes', 'time'],
  totalMarks: ['total marks', 'marks', 'total'],
  pyqYear: ['pyq year', 'year', 'exam'],
};

const COVER_LABELS: Record<CoverField, string> = {
  title: 'Title',
  stream: 'Stream',
  kind: 'Kind',
  duration: 'Duration (min)',
  totalMarks: 'Total marks',
  pyqYear: 'PYQ year',
};

export function readPaperCover(
  table: Table | undefined,
  streamCodes: readonly string[],
): {cover: PaperCover | null; problems: string[]} {
  if (!table) {
    return {cover: null, problems: [`The workbook has no “${PAPER_SHEET_NAME}” sheet`]};
  }

  const columns = new Map<CoverField, number>();
  table.headers.forEach((header, index) => {
    const normalised = normaliseHeader(header);
    for (const field of COVER_FIELDS) {
      if (!columns.has(field) && COVER_ALIASES[field].includes(normalised)) {
        columns.set(field, index);
      }
    }
  });

  const row = table.rows[0];
  if (!row) {
    return {
      cover: null,
      problems: [`The “${PAPER_SHEET_NAME}” sheet has no row under its headings`],
    };
  }

  const value = (field: CoverField): string => {
    const at = columns.get(field);
    return at === undefined ? '' : (row[at] ?? '').trim();
  };

  const problems: string[] = [];
  for (const field of ['title', 'stream', 'kind', 'duration', 'totalMarks'] as const) {
    if (value(field) === '') problems.push(`${COVER_LABELS[field]} is missing`);
  }

  const streamCode = value('stream').toUpperCase();
  if (streamCode !== '' && !streamCodes.includes(streamCode)) {
    problems.push(`Stream “${value('stream')}” is not set up in this system`);
  }

  const kind = KIND_WORDS[normaliseHeader(value('kind'))];
  if (value('kind') !== '' && !kind) {
    problems.push(`Kind is “${value('kind')}”; write Live, Model or PYQ`);
  }

  const durationMin = Number(value('duration'));
  if (value('duration') !== '' && (!Number.isFinite(durationMin) || durationMin <= 0)) {
    problems.push(`Duration is “${value('duration')}”; write the minutes as a number`);
  }

  const totalMarks = Number(value('totalMarks'));
  if (value('totalMarks') !== '' && (!Number.isFinite(totalMarks) || totalMarks <= 0)) {
    problems.push(`Total marks is “${value('totalMarks')}”; write a number`);
  }

  if (problems.length > 0) return {cover: null, problems};

  return {
    cover: {
      title: value('title'),
      streamCode,
      kind: kind ?? 'MODEL',
      durationMin,
      totalMarks,
      pyqYear: value('pyqYear') || null,
    },
    problems: [],
  };
}

// ---------------------------------------------------------------------------
// The paper
// ---------------------------------------------------------------------------

/** The `OR group` column on the Q8 sheet, read per file row. */
const OR_GROUP_ALIASES = ['or group', 'or', 'group', 'part', 'option group'];

function orGroupsByRow(table: Table | undefined): Map<number, number | null> {
  const found = new Map<number, number | null>();
  if (!table) return found;

  const at = table.headers.findIndex((header) =>
    OR_GROUP_ALIASES.includes(normaliseHeader(header)),
  );
  if (at === -1) return found;

  table.rows.forEach((cells, index) => {
    const rowNumber = table.rowNumbers[index] ?? index + 2;
    const raw = (cells[at] ?? '').trim();
    const value = Number(raw);
    found.set(rowNumber, raw !== '' && Number.isInteger(value) ? value : null);
  });
  return found;
}

/**
 * Where a question sits in the paper.
 *
 * Only Q8 is ambiguous from the type alone: the OR group says which part a
 * code question belongs to, because Q8A and Q8B are both CODE and in Commerce
 * both are HyperText Markup Language, so the language cannot decide it.
 */
function sectionOf(question: DraftQuestion, orGroup: number | null): SectionCode {
  switch (question.type) {
    case 'FIB':
      return 'Q1';
    case 'TF':
      return 'Q2';
    case 'MCQ1':
      return 'Q3';
    case 'MCQ2':
      return 'Q4';
    case 'MCQ3':
      return 'Q5';
    case 'MATCH':
      return 'Q6';
    case 'SHORT':
      return 'Q7';
    case 'CODE':
      return orGroup === 2 ? 'Q8B' : 'Q8A';
    default: {
      const unreachable: never = question.type;
      throw new Error(`Unknown question type: ${String(unreachable)}`);
    }
  }
}

/** How many questions a section of the paper holds, OR options included. */
export function questionsExpected(section: BlueprintSection): number {
  switch (section.code) {
    case 'Q6':
      return section.pairs;
    case 'Q7':
      return section.shown;
    case 'Q8A':
    case 'Q8B':
      return section.options;
    default:
      return section.count;
  }
}

export function buildPaperPreview(
  sheets: Readonly<Record<string, Table>>,
  context: PaperImportContext,
): PaperPreview {
  const {[PAPER_SHEET_NAME]: coverTable, ...questionSheets} = sheets;
  const {cover, problems: coverProblems} = readPaperCover(
    coverTable ?? findCoverSheet(sheets),
    Object.keys(context.blueprints),
  );

  const preview: QuestionPreview = buildQuestionPreview(questionSheets, context);
  const orGroups = orGroupsByRow(sheets.Q8_CODE);

  const positions = new Map<SectionCode, number>();
  const items: PaperItemDraft[] = [];
  const errors = [...preview.errors];

  for (const question of preview.questions) {
    const orGroup = question.type === 'CODE' ? (orGroups.get(question.rowNumber) ?? null) : null;

    if (question.type === 'CODE' && orGroup === null) {
      errors.push({
        sheetName: question.sheetName,
        rowNumber: question.rowNumber,
        conceptCode: question.conceptCode,
        preview: question.body.slice(0, 60),
        problems: ['OR group is missing; write 1 for Q8A or 2 for Q8B'],
      });
      continue;
    }
    if (orGroup !== null && orGroup !== 1 && orGroup !== 2) {
      errors.push({
        sheetName: question.sheetName,
        rowNumber: question.rowNumber,
        conceptCode: question.conceptCode,
        preview: question.body.slice(0, 60),
        problems: [`OR group is ${orGroup}; write 1 for Q8A or 2 for Q8B`],
      });
      continue;
    }

    // A question that is not for this paper's stream would be marked against
    // the wrong chapter in every report afterwards.
    if (cover && question.streamCode !== cover.streamCode) {
      errors.push({
        sheetName: question.sheetName,
        rowNumber: question.rowNumber,
        conceptCode: question.conceptCode,
        preview: question.body.slice(0, 60),
        problems: [
          `${question.conceptCode} belongs to ${question.streamCode}, and this paper is for ${cover.streamCode}`,
        ],
      });
      continue;
    }

    const section = sectionOf(question, orGroup);
    const position = (positions.get(section) ?? 0) + 1;
    positions.set(section, position);
    items.push({question, section, position, orGroup});
  }

  const blueprint = cover ? context.blueprints[cover.streamCode] : undefined;
  const sections = blueprint ? checkSections(blueprint, items) : [];

  return {
    cover,
    coverProblems,
    items,
    errors,
    sheets: preview.sheets,
    sections,
    totalMarks: blueprint ? blueprint.sections.reduce((sum, s) => sum + sectionMarks(s), 0) : 0,
    ok:
      cover !== null &&
      coverProblems.length === 0 &&
      errors.length === 0 &&
      sections.every((check) => check.problems.length === 0),
  };
}

/**
 * Compares what the file holds with what the blueprint asks for, section by
 * section — the check spec §13.3 calls for before a paper may be created.
 */
function checkSections(blueprint: Blueprint, items: PaperItemDraft[]): SectionCheck[] {
  return sectionsInOrder(blueprint).map((section) => {
    const mine = items.filter((item) => item.section === section.code);
    const expected = questionsExpected(section);
    const problems: string[] = [];

    if (mine.length !== expected) {
      problems.push(
        `${section.code} has ${mine.length} ${mine.length === 1 ? 'question' : 'questions'}; the paper needs ${expected}`,
      );
    }

    const wrongMarks = mine.filter((item) => item.question.marks !== marksPerQuestion(section));
    if (wrongMarks.length > 0) {
      problems.push(
        `${wrongMarks.length} of them are not worth ${marksPerQuestion(section)} marks each`,
      );
    }

    // Q8A is HyperText Markup Language and Q8B is whatever the stream's
    // blueprint says — JavaScript for Science, HTML again for Commerce.
    if (section.type === 'CODE') {
      const wrongLanguage = mine.filter(
        (item) =>
          (item.question.codeLanguage ?? '').toUpperCase() !== section.language.toUpperCase(),
      );
      if (wrongLanguage.length > 0) {
        problems.push(`${section.code} must be ${section.language}`);
      }
    }

    return {
      section: section.code,
      expected,
      found: mine.length,
      expectedMarks: sectionMarks(section),
      foundMarks: mine.reduce((sum, item) => sum + item.question.marks, 0),
      problems,
    };
  });
}

function marksPerQuestion(section: BlueprintSection): number {
  // A Q6 pair is one mark whatever the section carries (D-16).
  return section.code === 'Q6' ? 1 : section.marksEach;
}

/** A cover sheet named something else — "Paper details", say. */
function findCoverSheet(sheets: Readonly<Record<string, Table>>): Table | undefined {
  for (const [name, table] of Object.entries(sheets)) {
    if (normaliseHeader(name).startsWith('paper')) return table;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// A paper uploaded from the Papers screen (D-126)
// ---------------------------------------------------------------------------

/**
 * The paper's details come from the upload form, not a cover sheet: the
 * teacher has just typed them. Marks are the blueprint's, never the file's.
 */
export interface UploadedPaperCover {
  title: string;
  streamCode: string;
  kind: 'MODEL' | 'PYQ';
  durationMin: number;
  pyqYear: string | null;
}

/** The column that says where a question sits: Q1 … Q7, Q8A or Q8B. */
export const SECTION_COLUMN = 'Section*';
const SECTION_ALIASES = ['section', 'section no', 'question no', 'question number', 'q no'];

/** What each section of the board paper holds. */
export const SECTION_TYPES: Readonly<Record<SectionCode, DraftQuestion['type']>> = {
  Q1: 'FIB',
  Q2: 'TF',
  Q3: 'MCQ1',
  Q4: 'MCQ2',
  Q5: 'MCQ3',
  Q6: 'MATCH',
  Q7: 'SHORT',
  Q8A: 'CODE',
  Q8B: 'CODE',
};

const TYPE_WORDS: Readonly<Record<DraftQuestion['type'], string>> = {
  FIB: 'fill-in-the-blank questions',
  TF: 'true-or-false questions',
  MCQ1: 'one-correct multiple choice questions',
  MCQ2: 'two-correct multiple choice questions',
  MCQ3: 'three-correct multiple choice questions',
  MATCH: 'match pairs',
  SHORT: 'short answers',
  CODE: 'code questions',
};

/** The Section cell of every row of one sheet, by the row's number in the file. */
function sectionsByRow(table: Table | undefined): Map<number, string> | null {
  if (!table) return null;
  const at = table.headers.findIndex((header) => SECTION_ALIASES.includes(normaliseHeader(header)));
  if (at === -1) return null;
  const found = new Map<number, string>();
  table.rows.forEach((cells, index) => {
    const rowNumber = table.rowNumbers[index] ?? index + 2;
    found.set(rowNumber, (cells[at] ?? '').trim());
  });
  return found;
}

/** "q 4" → "Q4", "Q8 a" → "Q8A". Null when it is not a section of the paper. */
export function readSectionCode(raw: string): SectionCode | 'Q8' | null {
  const compact = raw.toUpperCase().replace(/[\s.]/g, '');
  const code = /^\d/.test(compact) ? `Q${compact}` : compact;
  if (code === 'Q8') return 'Q8';
  return code in SECTION_TYPES ? (code as SectionCode) : null;
}

/**
 * A model paper or PYQ from the question-bank workbook with a Section column.
 *
 * Every row goes through the bank's own validation first — the same problems,
 * worded the same way — and then three more checks: the Section is there, it
 * is a section of the paper, and it holds this sheet's kind of question (a
 * true-or-false row marked Q3 is a mistake, not a Q3). Last, the whole file
 * is held against the subject's blueprint, section by section.
 */
export function buildUploadedPaperPreview(
  sheets: Readonly<Record<string, Table>>,
  context: QuestionImportContext,
  cover: UploadedPaperCover,
): PaperPreview {
  const questionSheets = Object.fromEntries(
    Object.entries(sheets).filter(([name]) => normaliseHeader(name) !== 'paper'),
  );
  const preview = buildQuestionPreview(questionSheets, context);
  const sections = new Map(
    Object.entries(questionSheets).map(([name, table]) => [name, sectionsByRow(table)]),
  );

  const positions = new Map<SectionCode, number>();
  const items: PaperItemDraft[] = [];
  const errors = [...preview.errors];

  const refuse = (question: DraftQuestion, problem: string): void => {
    errors.push({
      sheetName: question.sheetName,
      rowNumber: question.rowNumber,
      conceptCode: question.conceptCode,
      preview: question.body.slice(0, 60),
      problems: [problem],
    });
  };

  for (const question of preview.questions) {
    const column = sections.get(question.sheetName);
    if (!column) {
      refuse(question, `The ${question.sheetName} sheet has no Section column`);
      continue;
    }
    const raw = column.get(question.rowNumber) ?? '';
    if (raw === '') {
      refuse(question, 'Section is missing; write Q1 to Q7, or Q8A or Q8B for code');
      continue;
    }
    const section = readSectionCode(raw);
    if (section === 'Q8') {
      refuse(question, 'Section is Q8; write Q8A or Q8B, the part this option belongs to');
      continue;
    }
    if (!section) {
      refuse(question, `Section “${raw}” is not part of the paper; write Q1 to Q7, Q8A or Q8B`);
      continue;
    }
    if (SECTION_TYPES[section] !== question.type) {
      refuse(
        question,
        `Section ${section} holds ${TYPE_WORDS[SECTION_TYPES[section]]}; this row is on the ${question.sheetName} sheet`,
      );
      continue;
    }
    if (question.streamCode !== cover.streamCode) {
      refuse(
        question,
        `${question.conceptCode} belongs to ${question.streamCode}, and this paper is for ${cover.streamCode}`,
      );
      continue;
    }

    const position = (positions.get(section) ?? 0) + 1;
    positions.set(section, position);
    const orGroup = section === 'Q8A' ? 1 : section === 'Q8B' ? 2 : null;
    items.push({question, section, position, orGroup});
  }

  const blueprint = context.blueprints[cover.streamCode];
  const sectionChecks = blueprint ? checkSections(blueprint, items) : [];
  const coverProblems = blueprint ? [] : [`${cover.streamCode} has no blueprint yet`];

  return {
    cover: {...cover, totalMarks: blueprint?.totalMarks ?? 0},
    coverProblems,
    items,
    errors,
    sheets: preview.sheets,
    sections: sectionChecks,
    totalMarks: blueprint ? blueprint.sections.reduce((sum, s) => sum + sectionMarks(s), 0) : 0,
    ok:
      coverProblems.length === 0 &&
      errors.length === 0 &&
      items.length > 0 &&
      sectionChecks.every((check) => check.problems.length === 0),
  };
}
