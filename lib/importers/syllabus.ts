import {normaliseHeader} from './students';
import type {Table} from './table';

/**
 * The syllabus tree from the super admin's spreadsheet (spec §13.1).
 *
 * One row per concept, carrying its chapter and topic with it. That shape is
 * what a person can actually type and sort in Excel; turning it back into a
 * tree — and noticing where the file disagrees with itself — is this file's
 * whole job.
 *
 * Pure: a `Table` in, a description of what would happen out. Nothing is
 * written here, so the review screen can show exactly what "Activate" will do.
 *
 * Codes are built, never typed (spec §13.1): chapter `SCI-3`, concept
 * `SCI-3.2.1`. A typo in a code column would be invisible until a paper came
 * out wrong, so there is no code column.
 */

export const SYLLABUS_FIELDS = [
  'standard',
  'stream',
  'chapterNo',
  'chapterName',
  'topicNo',
  'topicName',
  'conceptNo',
  'conceptName',
  'conceptSummary',
] as const;

export type SyllabusField = (typeof SYLLABUS_FIELDS)[number];

/** The first entry of each list is the heading the generated template uses. */
const ALIASES: Record<SyllabusField, readonly string[]> = {
  standard: ['standard', 'std', 'class'],
  stream: ['stream', 'stream code', 'course'],
  chapterNo: ['chapter no', 'chapter number', 'chapter', 'ch no', 'ch'],
  chapterName: ['chapter name', 'chapter title', 'name of chapter'],
  topicNo: ['topic no', 'topic number', 'topic', 'section no'],
  topicName: ['topic name', 'topic title', 'name of topic'],
  conceptNo: ['concept no', 'concept number', 'concept', 'sub topic no', 'subtopic no'],
  conceptName: ['concept name', 'concept title', 'name of concept', 'sub topic', 'subtopic'],
  conceptSummary: ['concept summary', 'summary', 'description', 'short note', 'about'],
};

const REQUIRED: readonly SyllabusField[] = [
  'standard',
  'stream',
  'chapterNo',
  'chapterName',
  'topicNo',
  'topicName',
  'conceptNo',
  'conceptName',
];

const LABELS: Record<SyllabusField, string> = {
  standard: 'Standard',
  stream: 'Stream',
  chapterNo: 'Chapter no',
  chapterName: 'Chapter name',
  topicNo: 'Topic no',
  topicName: 'Topic name',
  conceptNo: 'Concept no',
  conceptName: 'Concept name',
  conceptSummary: 'Concept summary',
};

/** Stream wording the file may use, mapped to our `Stream.code`. */
const STREAM_CODES: Record<string, string> = {
  sci: 'SCI',
  science: 'SCI',
  'xii science': 'SCI',
  com: 'COM',
  comm: 'COM',
  commerce: 'COM',
  'xii commerce': 'COM',
  'xi common': 'XI_COMMON',
  common: 'XI_COMMON',
  general: 'XI_COMMON',
};

/** Std 11 is one common syllabus; Std 12 splits into two (spec §1). */
const STANDARD_FOR_STREAM: Record<string, number> = {SCI: 12, COM: 12, XI_COMMON: 11};

export function syllabusFieldForHeader(header: string): SyllabusField | null {
  const normalised = normaliseHeader(header);
  if (normalised === '') return null;
  for (const field of SYLLABUS_FIELDS) {
    if (ALIASES[field].includes(normalised)) return field;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

export interface SyllabusConcept {
  /** 1-based row in the file, counting the header — what Excel shows. */
  rowNumber: number;
  /** "3.2.1" */
  number: string;
  /** "SCI-3.2.1" */
  code: string;
  name: string;
  summary: string | null;
}

export interface SyllabusTopic {
  /** "3.2" */
  number: string;
  name: string;
  concepts: SyllabusConcept[];
}

export interface SyllabusChapter {
  number: number;
  /** "SCI-3" */
  code: string;
  name: string;
  topics: SyllabusTopic[];
}

export interface SyllabusStream {
  streamCode: string;
  chapters: SyllabusChapter[];
}

export interface SyllabusRowProblem {
  rowNumber: number;
  conceptNo: string | null;
  conceptName: string | null;
  /** All of them. The review screen shows these joined. */
  problems: string[];
}

export interface SyllabusPreview {
  /** Data rows in the file, excluding the header and blank lines. */
  totalRows: number;
  /** The standard every good row agreed on, if they agreed. */
  standard: number | null;
  streams: SyllabusStream[];
  errors: SyllabusRowProblem[];
  /** Required headings the file does not have at all. */
  missingColumns: SyllabusField[];
  counts: {chapters: number; topics: number; concepts: number};
}

export interface SyllabusImportContext {
  /** `Stream.code` values that exist. */
  streamCodes: readonly string[];
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export function buildSyllabusPreview(
  table: Table,
  context: SyllabusImportContext,
): SyllabusPreview {
  const columns = table.headers.map((header) => ({
    header,
    field: syllabusFieldForHeader(header),
  }));
  const present = new Set(columns.map((column) => column.field).filter(Boolean));
  const missingColumns = REQUIRED.filter((field) => !present.has(field));

  if (missingColumns.length > 0) {
    // One row cannot be good if a whole column is absent, so say it once
    // rather than on every line of a 400-row file.
    return {
      totalRows: table.rows.length,
      standard: null,
      streams: [],
      errors: [],
      missingColumns,
      counts: {chapters: 0, topics: 0, concepts: 0},
    };
  }

  const errors: SyllabusRowProblem[] = [];
  const builder = new TreeBuilder();
  let standard: number | null = null;

  table.rows.forEach((cells, index) => {
    const rowNumber = table.rowNumbers[index] ?? index + 2;
    const value = (field: SyllabusField): string => {
      const at = columns.findIndex((column) => column.field === field);
      return at === -1 ? '' : (cells[at] ?? '').trim();
    };

    const problems: string[] = [];
    const conceptNo = value('conceptNo');
    const conceptName = value('conceptName');

    for (const field of REQUIRED) {
      if (value(field) === '') problems.push(`${LABELS[field]} is missing`);
    }

    const rawStandard = value('standard');
    const rowStandard = /^(11|12)$/.test(rawStandard) ? Number(rawStandard) : null;
    if (rawStandard !== '' && rowStandard === null) {
      problems.push(`Standard is “${rawStandard}”; use 11 or 12`);
    }

    const rawStream = value('stream');
    const streamCode = STREAM_CODES[normaliseHeader(rawStream)] ?? null;
    if (rawStream !== '' && streamCode === null) {
      problems.push(`Stream is “${rawStream}”; use SCI, COM or XI_COMMON`);
    } else if (streamCode !== null && !context.streamCodes.includes(streamCode)) {
      problems.push(`Stream “${rawStream}” is not set up in this system`);
    } else if (streamCode !== null && rowStandard !== null) {
      const expected = STANDARD_FOR_STREAM[streamCode];
      if (expected !== undefined && expected !== rowStandard) {
        problems.push(`Stream ${streamCode} belongs to Standard ${expected}, not ${rowStandard}`);
      }
    }

    // A syllabus version belongs to one standard, so a file carrying both
    // would have to become two versions. Better to send it back (D-34).
    if (rowStandard !== null) {
      if (standard === null) standard = rowStandard;
      else if (standard !== rowStandard) {
        problems.push(
          `File mixes Standard ${standard} and ${rowStandard}; import one standard at a time`,
        );
      }
    }

    const chapterNo = parseChapterNumber(value('chapterNo'));
    if (value('chapterNo') !== '' && chapterNo === null) {
      problems.push(`Chapter no is “${value('chapterNo')}”; use a whole number such as 3`);
    }

    const topicNo = value('topicNo');
    if (topicNo !== '' && chapterNo !== null && !isChildNumber(String(chapterNo), topicNo)) {
      problems.push(
        `Topic no “${topicNo}” is not inside chapter ${chapterNo}; expected ${chapterNo}.1, ${chapterNo}.2 …`,
      );
    }

    if (conceptNo !== '' && topicNo !== '' && !isChildNumber(topicNo, conceptNo)) {
      problems.push(
        `Concept no “${conceptNo}” is not inside topic ${topicNo}; expected ${topicNo}.1, ${topicNo}.2 …`,
      );
    }

    if (problems.length === 0 && streamCode !== null && chapterNo !== null) {
      const clash = builder.add({
        rowNumber,
        streamCode,
        chapterNo,
        chapterName: value('chapterName'),
        topicNo,
        topicName: value('topicName'),
        conceptNo,
        conceptName,
        summary: value('conceptSummary') || null,
      });
      if (clash) problems.push(clash);
    }

    if (problems.length > 0) {
      errors.push({
        rowNumber,
        conceptNo: conceptNo || null,
        conceptName: conceptName || null,
        problems,
      });
    }
  });

  const streams = builder.result();
  return {
    totalRows: table.rows.length,
    standard,
    streams,
    errors,
    missingColumns: [],
    counts: countTree(streams),
  };
}

interface IncomingRow {
  rowNumber: number;
  streamCode: string;
  chapterNo: number;
  chapterName: string;
  topicNo: string;
  topicName: string;
  conceptNo: string;
  conceptName: string;
  summary: string | null;
}

/**
 * Collects rows into the tree, and reports the three ways a file can disagree
 * with itself: the same chapter or topic under two names, or the same concept
 * number twice.
 *
 * Each of those is a typo a person makes while dragging a formula down a
 * column, and each would otherwise import as a second chapter with a slightly
 * different name — far harder to spot afterwards than a refused row.
 */
class TreeBuilder {
  private readonly streams = new Map<string, Map<number, SyllabusChapter>>();
  private readonly chapterRow = new Map<string, {name: string; rowNumber: number}>();
  private readonly topicRow = new Map<string, {name: string; rowNumber: number}>();
  private readonly conceptRow = new Map<string, number>();

  add(row: IncomingRow): string | null {
    const chapterKey = `${row.streamCode}-${row.chapterNo}`;
    const seenChapter = this.chapterRow.get(chapterKey);
    if (seenChapter && seenChapter.name !== row.chapterName) {
      return `Chapter ${row.chapterNo} is “${seenChapter.name}” on row ${seenChapter.rowNumber} and “${row.chapterName}” here`;
    }

    const topicKey = `${row.streamCode}-${row.topicNo}`;
    const seenTopic = this.topicRow.get(topicKey);
    if (seenTopic && seenTopic.name !== row.topicName) {
      return `Topic ${row.topicNo} is “${seenTopic.name}” on row ${seenTopic.rowNumber} and “${row.topicName}” here`;
    }

    const conceptKey = `${row.streamCode}-${row.conceptNo}`;
    const seenConcept = this.conceptRow.get(conceptKey);
    if (seenConcept !== undefined) {
      return `Concept ${row.conceptNo} is already on row ${seenConcept}`;
    }

    this.chapterRow.set(chapterKey, {name: row.chapterName, rowNumber: row.rowNumber});
    this.topicRow.set(topicKey, {name: row.topicName, rowNumber: row.rowNumber});
    this.conceptRow.set(conceptKey, row.rowNumber);

    let chapters = this.streams.get(row.streamCode);
    if (!chapters) {
      chapters = new Map();
      this.streams.set(row.streamCode, chapters);
    }

    let chapter = chapters.get(row.chapterNo);
    if (!chapter) {
      chapter = {
        number: row.chapterNo,
        code: chapterKey,
        name: row.chapterName,
        topics: [],
      };
      chapters.set(row.chapterNo, chapter);
    }

    let topic = chapter.topics.find((candidate) => candidate.number === row.topicNo);
    if (!topic) {
      topic = {number: row.topicNo, name: row.topicName, concepts: []};
      chapter.topics.push(topic);
    }

    topic.concepts.push({
      rowNumber: row.rowNumber,
      number: row.conceptNo,
      code: conceptKey,
      name: row.conceptName,
      summary: row.summary,
    });

    return null;
  }

  /** The tree in syllabus order, whatever order the rows arrived in. */
  result(): SyllabusStream[] {
    return [...this.streams.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([streamCode, chapters]) => ({
        streamCode,
        chapters: [...chapters.values()]
          .sort((a, b) => a.number - b.number)
          .map((chapter) => ({
            ...chapter,
            topics: [...chapter.topics]
              .sort((a, b) => compareNumbers(a.number, b.number))
              .map((topic) => ({
                ...topic,
                concepts: [...topic.concepts].sort((a, b) => compareNumbers(a.number, b.number)),
              })),
          })),
      }));
  }
}

function countTree(streams: SyllabusStream[]): {
  chapters: number;
  topics: number;
  concepts: number;
} {
  let chapters = 0;
  let topics = 0;
  let concepts = 0;
  for (const stream of streams) {
    chapters += stream.chapters.length;
    for (const chapter of stream.chapters) {
      topics += chapter.topics.length;
      for (const topic of chapter.topics) concepts += topic.concepts.length;
    }
  }
  return {chapters, topics, concepts};
}

function parseChapterNumber(text: string): number | null {
  if (!/^\d{1,2}$/.test(text)) return null;
  const value = Number(text);
  return value >= 1 ? value : null;
}

/** Is `child` exactly one level below `parent` — "3.2" under "3", "3.2.1" under "3.2"? */
function isChildNumber(parent: string, child: string): boolean {
  if (!/^\d+(\.\d+)*$/.test(child)) return false;
  const parentParts = parent.split('.');
  const childParts = child.split('.');
  if (childParts.length !== parentParts.length + 1) return false;
  return parentParts.every((part, index) => childParts[index] === part);
}

/** "3.10" sorts after "3.2", which a plain string compare gets backwards. */
function compareNumbers(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
