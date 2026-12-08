import {describe, expect, it} from 'vitest';
import {questionsForCell} from '../../lib/engine/blueprint';
import {COMMERCE_BLUEPRINT, SCIENCE_BLUEPRINT} from '../../prisma/seed/blueprints';
import {
  SAMPLE_BODY_PREFIX,
  buildSampleQuestionsForChapter,
  type SampleConceptRef,
} from '../../prisma/seed/sample-questions';

/**
 * M1's Definition of Done says the seed must leave every blueprint cell
 * fillable three times over. That is a property of the generator, so it is
 * checked here rather than by eyeballing the seed output.
 */

const REPEATS = 3;

function concepts(chapterCode: string, count = 3): SampleConceptRef[] {
  return Array.from({length: count}, (_, i) => ({
    id: `${chapterCode}-concept-${i}`,
    code: `${chapterCode}.${i}`,
    name: `Concept ${i}`,
  }));
}

describe.each([
  ['Science', SCIENCE_BLUEPRINT],
  ['Commerce', COMMERCE_BLUEPRINT],
])('sample questions for %s', (_name, blueprint) => {
  const chapters = Object.keys(blueprint.matrix);

  it('fills every cell three times over', () => {
    for (const chapterCode of chapters) {
      const rows = buildSampleQuestionsForChapter({
        blueprint,
        chapterCode,
        concepts: concepts(chapterCode),
        createdById: 'seed',
        repeats: REPEATS,
      });

      for (const section of blueprint.sections) {
        const marks =
          (blueprint.matrix[chapterCode]?.[section.code] ?? 0) +
          (blueprint.optionalMatrix[chapterCode]?.[section.code] ?? 0);
        const needed = questionsForCell(section, marks);
        const built = rows.filter((r) => r.type === section.type).length;

        if (needed === 0) continue;
        // Q8A and Q8B are both CODE rows, so compare the section's own share.
        expect(built).toBeGreaterThanOrEqual(needed * REPEATS);
      }
    }
  });

  it('marks every row as a sample so one delete clears them', () => {
    const rows = buildSampleQuestionsForChapter({
      blueprint,
      chapterCode: chapters[0]!,
      concepts: concepts(chapters[0]!),
      createdById: 'seed',
      repeats: REPEATS,
    });

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.source).toBe('SAMPLE');
      expect(row.body.startsWith(SAMPLE_BODY_PREFIX)).toBe(true);
    }
  });

  it('gives each question type an answer the scorer can read', () => {
    const rows = chapters.flatMap((chapterCode) =>
      buildSampleQuestionsForChapter({
        blueprint,
        chapterCode,
        concepts: concepts(chapterCode),
        createdById: 'seed',
        repeats: REPEATS,
      }),
    );

    for (const row of rows) {
      switch (row.type) {
        case 'FIB':
          expect(typeof row.answerKey).toBe('string');
          break;
        case 'TF':
          expect(typeof row.answerKey).toBe('boolean');
          break;
        case 'MCQ1':
          expect(typeof row.answerKey).toBe('number');
          expect(row.options).toHaveLength(4);
          break;
        case 'MCQ2':
          expect(row.answerKey).toHaveLength(2);
          expect(row.options).toHaveLength(5);
          break;
        case 'MCQ3':
          expect(row.answerKey).toHaveLength(3);
          expect(row.options).toHaveLength(6);
          break;
        case 'MATCH':
          // One pair per bank item (D-16): a left item, its right item, and
          // the distractors this pair brings to the right column.
          expect(typeof row.answerKey).toBe('string');
          expect(row.marks).toBe(1);
          expect(row.options).toHaveProperty('distractors');
          break;
        case 'SHORT':
        case 'CODE':
          // Marked by hand — there is no key, only a model answer.
          expect(row.answerKey ?? null).toBeNull();
          expect(row.modelAnswer).toBeTruthy();
          expect(row.markingPoints as string[]).not.toHaveLength(0);
          break;
        default:
          throw new Error(`Unexpected question type ${row.type}`);
      }
    }
  });

  it('never selects a wrong option as correct', () => {
    const rows = chapters
      .flatMap((chapterCode) =>
        buildSampleQuestionsForChapter({
          blueprint,
          chapterCode,
          concepts: concepts(chapterCode),
          createdById: 'seed',
          repeats: REPEATS,
        }),
      )
      .filter((r) => r.type === 'MCQ1' || r.type === 'MCQ2' || r.type === 'MCQ3');

    for (const row of rows) {
      const options = row.options as string[];
      const keys = Array.isArray(row.answerKey) ? row.answerKey : [row.answerKey as number];
      expect(new Set(keys).size).toBe(keys.length);
      for (const index of keys) {
        expect(options[index as number]).toContain('(correct)');
      }
      const marked = options.filter((o) => o.includes('(correct)')).length;
      expect(marked).toBe(keys.length);
    }
  });

  it('writes Commerce code questions in HTML and Science Q8B in JavaScript', () => {
    const rows = chapters.flatMap((chapterCode) =>
      buildSampleQuestionsForChapter({
        blueprint,
        chapterCode,
        concepts: concepts(chapterCode),
        createdById: 'seed',
        repeats: REPEATS,
      }),
    );
    const languages = new Set(rows.filter((r) => r.type === 'CODE').map((r) => r.codeLanguage));
    const expected = new Set(
      blueprint.sections
        .filter((s) => s.code === 'Q8A' || s.code === 'Q8B')
        .map((s) => (s.code === 'Q8A' ? 'HTML' : (s as {language: string}).language)),
    );
    expect(languages).toEqual(expected);
  });
});
