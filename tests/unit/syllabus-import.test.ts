import {describe, expect, it} from 'vitest';
import {
  type SyllabusImportContext,
  buildSyllabusPreview,
  syllabusFieldForHeader,
} from '../../lib/importers/syllabus';
import type {Table} from '../../lib/importers/table';
import {buildSyllabusTemplate} from '../../lib/templates/syllabus';
import {readTable} from '../../lib/importers/table';

/**
 * The syllabus file (spec §13.1).
 *
 * One row per concept, with the chapter and topic repeated down the rows. Most
 * of these tests are about the ways that shape can disagree with itself —
 * a chapter under two spellings, a concept number that is not inside its
 * topic — because each of those would otherwise import as a second chapter
 * nobody notices until a paper comes out wrong.
 */

const HEADERS = [
  'Standard*',
  'Stream*',
  'Chapter no*',
  'Chapter name*',
  'Topic no*',
  'Topic name*',
  'Concept no*',
  'Concept name*',
  'Concept summary',
];

const CONTEXT: SyllabusImportContext = {streamCodes: ['SCI', 'COM', 'XI_COMMON']};

function row(
  overrides: Partial<{
    standard: string;
    stream: string;
    chapterNo: string;
    chapterName: string;
    topicNo: string;
    topicName: string;
    conceptNo: string;
    conceptName: string;
    summary: string;
  }> = {},
): string[] {
  const base = {
    standard: '12',
    stream: 'SCI',
    chapterNo: '3',
    chapterName: 'Advanced JavaScript',
    topicNo: '3.2',
    topicName: 'Events',
    conceptNo: '3.2.1',
    conceptName: 'onclick event',
    summary: 'Runs a function when the user clicks an element.',
    ...overrides,
  };
  return [
    base.standard,
    base.stream,
    base.chapterNo,
    base.chapterName,
    base.topicNo,
    base.topicName,
    base.conceptNo,
    base.conceptName,
    base.summary,
  ];
}

function tableOf(rows: string[][], headers: string[] = HEADERS): Table {
  return {headers, rows, rowNumbers: rows.map((_, index) => index + 2)};
}

describe('header aliases', () => {
  it('reads the template headings, asterisks and all', () => {
    expect(syllabusFieldForHeader('Chapter no*')).toBe('chapterNo');
    expect(syllabusFieldForHeader('Concept summary')).toBe('conceptSummary');
  });

  it('answers to the short forms a person actually types', () => {
    expect(syllabusFieldForHeader('Ch no')).toBe('chapterNo');
    expect(syllabusFieldForHeader('Sub topic')).toBe('conceptName');
    expect(syllabusFieldForHeader('Summary')).toBe('conceptSummary');
  });

  it('does not invent a field for an unknown heading', () => {
    expect(syllabusFieldForHeader('Teacher')).toBeNull();
  });
});

describe('building the tree', () => {
  it('turns repeated chapter and topic rows into one chapter', () => {
    const preview = buildSyllabusPreview(
      tableOf([
        row({conceptNo: '3.2.1', conceptName: 'onclick event'}),
        row({conceptNo: '3.2.2', conceptName: 'onload event'}),
        row({topicNo: '3.3', topicName: 'DOM', conceptNo: '3.3.1', conceptName: 'getElementById'}),
      ]),
      CONTEXT,
    );

    expect(preview.errors).toEqual([]);
    expect(preview.counts).toEqual({chapters: 1, topics: 2, concepts: 3});

    const chapter = preview.streams[0]?.chapters[0];
    expect(chapter?.code).toBe('SCI-3');
    expect(chapter?.topics.map((topic) => topic.number)).toEqual(['3.2', '3.3']);
  });

  it('builds codes from the stream and the numbers, never from a column', () => {
    const preview = buildSyllabusPreview(tableOf([row()]), CONTEXT);
    const concept = preview.streams[0]?.chapters[0]?.topics[0]?.concepts[0];
    expect(concept?.code).toBe('SCI-3.2.1');
  });

  it('sorts 3.10 after 3.2 rather than before it', () => {
    const preview = buildSyllabusPreview(
      tableOf([
        row({conceptNo: '3.2.10', conceptName: 'tenth'}),
        row({conceptNo: '3.2.2', conceptName: 'second'}),
      ]),
      CONTEXT,
    );

    const concepts = preview.streams[0]?.chapters[0]?.topics[0]?.concepts;
    expect(concepts?.map((concept) => concept.number)).toEqual(['3.2.2', '3.2.10']);
  });

  it('keeps the streams apart', () => {
    const preview = buildSyllabusPreview(
      tableOf([
        row(),
        row({
          stream: 'COM',
          chapterNo: '2',
          chapterName: 'Digital Marketing',
          topicNo: '2.1',
          topicName: 'SEO',
          conceptNo: '2.1.1',
          conceptName: 'Keywords',
        }),
      ]),
      CONTEXT,
    );

    expect(preview.streams.map((stream) => stream.streamCode)).toEqual(['COM', 'SCI']);
    expect(preview.errors).toEqual([]);
  });

  it('accepts the long stream names as well as the codes', () => {
    const preview = buildSyllabusPreview(tableOf([row({stream: 'Science'})]), CONTEXT);
    expect(preview.errors).toEqual([]);
    expect(preview.streams[0]?.streamCode).toBe('SCI');
  });

  it('keeps the summary, and tolerates it being blank', () => {
    const preview = buildSyllabusPreview(
      tableOf([row(), row({conceptNo: '3.2.2', conceptName: 'onload', summary: ''})]),
      CONTEXT,
    );
    const concepts = preview.streams[0]?.chapters[0]?.topics[0]?.concepts;
    expect(concepts?.[0]?.summary).toContain('Runs a function');
    expect(concepts?.[1]?.summary).toBeNull();
  });
});

describe('rows that cannot work', () => {
  it('names a missing required column once, not once per row', () => {
    const headers = HEADERS.filter((header) => header !== 'Concept no*');
    const preview = buildSyllabusPreview(
      {
        headers,
        rows: [row().filter((_, index) => index !== 6), row().filter((_, index) => index !== 6)],
        rowNumbers: [2, 3],
      },
      CONTEXT,
    );

    expect(preview.missingColumns).toEqual(['conceptNo']);
    expect(preview.errors).toEqual([]);
    expect(preview.counts.concepts).toBe(0);
  });

  it('refuses a standard that is not 11 or 12', () => {
    const preview = buildSyllabusPreview(tableOf([row({standard: '10'})]), CONTEXT);
    expect(preview.errors[0]?.problems[0]).toContain('use 11 or 12');
  });

  it('refuses a stream that does not belong to the standard', () => {
    const preview = buildSyllabusPreview(tableOf([row({standard: '11', stream: 'SCI'})]), CONTEXT);
    expect(preview.errors[0]?.problems.join(' ')).toContain('Standard 12');
  });

  it('refuses a stream this system does not have', () => {
    const preview = buildSyllabusPreview(tableOf([row()]), {streamCodes: ['COM']});
    expect(preview.errors[0]?.problems[0]).toContain('not set up in this system');
  });

  it('refuses a topic number that is not inside its chapter', () => {
    const preview = buildSyllabusPreview(
      tableOf([row({topicNo: '4.1', conceptNo: '4.1.1'})]),
      CONTEXT,
    );
    expect(preview.errors[0]?.problems[0]).toContain('not inside chapter 3');
  });

  it('refuses a concept number that is not inside its topic', () => {
    const preview = buildSyllabusPreview(tableOf([row({conceptNo: '3.3.1'})]), CONTEXT);
    expect(preview.errors[0]?.problems[0]).toContain('not inside topic 3.2');
  });

  it('refuses a concept two levels below its topic', () => {
    const preview = buildSyllabusPreview(tableOf([row({conceptNo: '3.2.1.1'})]), CONTEXT);
    expect(preview.errors[0]?.problems[0]).toContain('not inside topic 3.2');
  });

  it('catches the same chapter under two spellings, and says which row', () => {
    const preview = buildSyllabusPreview(
      tableOf([
        row(),
        row({chapterName: 'Advance JavaScript', conceptNo: '3.2.2', conceptName: 'onload'}),
      ]),
      CONTEXT,
    );

    expect(preview.errors).toHaveLength(1);
    expect(preview.errors[0]?.problems[0]).toContain('on row 2');
    expect(preview.counts.concepts).toBe(1);
  });

  it('catches the same topic under two spellings', () => {
    const preview = buildSyllabusPreview(
      tableOf([row(), row({topicName: 'Event handling', conceptNo: '3.2.2', conceptName: 'x'})]),
      CONTEXT,
    );
    expect(preview.errors[0]?.problems[0]).toContain('Topic 3.2 is');
  });

  it('catches a repeated concept number', () => {
    const preview = buildSyllabusPreview(
      tableOf([row(), row({conceptName: 'Something else'})]),
      CONTEXT,
    );
    expect(preview.errors[0]?.problems[0]).toBe('Concept 3.2.1 is already on row 2');
  });

  it('refuses a file that carries two standards', () => {
    const preview = buildSyllabusPreview(
      tableOf([
        row(),
        row({
          standard: '11',
          stream: 'XI_COMMON',
          chapterNo: '1',
          chapterName: 'Basics',
          topicNo: '1.1',
          topicName: 'Hardware',
          conceptNo: '1.1.1',
          conceptName: 'CPU',
        }),
      ]),
      CONTEXT,
    );

    expect(preview.standard).toBe(12);
    expect(preview.errors[0]?.problems.join(' ')).toContain('import one standard at a time');
  });

  it('reports the row number Excel shows', () => {
    const preview = buildSyllabusPreview(
      {headers: HEADERS, rows: [row(), row({conceptNo: 'x'})], rowNumbers: [2, 7]},
      CONTEXT,
    );
    expect(preview.errors[0]?.rowNumber).toBe(7);
  });
});

describe('the generated template', () => {
  it('round-trips through the importer with no problems', async () => {
    const bytes = await buildSyllabusTemplate();
    const table = await readTable(bytes, 'syllabus-template.xlsx', {sheet: 'Syllabus'});
    const preview = buildSyllabusPreview(table, CONTEXT);

    // The two example rows are a real chapter with two concepts, which is the
    // point: a teacher who fills the file in by copying them cannot be wrong
    // about the shape.
    expect(preview.missingColumns).toEqual([]);
    expect(preview.errors).toEqual([]);
    expect(preview.counts).toEqual({chapters: 1, topics: 1, concepts: 2});
  });
});
