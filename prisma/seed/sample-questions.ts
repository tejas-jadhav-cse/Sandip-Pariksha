import {Difficulty, type Prisma, QSource, PubStatus, QType} from '@prisma/client';
import {
  type Blueprint,
  type BlueprintSection,
  type SectionCode,
  questionsForCell,
} from '../../lib/engine/blueprint';

/**
 * Sample question generator — development data only (`SEED_SAMPLE=true`).
 *
 * M1's Definition of Done asks that every blueprint cell can be filled three
 * times over, so the paper engine (M6) and the exam screen (M7) have something
 * real to work with long before faculty upload a question bank.
 *
 * Every body is prefixed `[Sample]` and every row carries `source: SAMPLE`, so
 * one delete on that column clears them all. The answers rotate through the
 * shapes the board's answer-writing rules care about (tags in angle brackets,
 * `alt+p`, file extensions, digits, symbols — spec §2.2) so the FIB normaliser
 * has realistic input to be tested against.
 */

export const SAMPLE_BODY_PREFIX = '[Sample]';

export interface SampleConceptRef {
  id: string;
  name: string;
  code: string;
}

const FIB_ANSWERS = ['<form>', 'alt+p', '.jpg', '6', '#', 'onclick', 'indexing', '<video>'];

const DIFFICULTIES = [Difficulty.EASY, Difficulty.MEDIUM, Difficulty.HARD];

function rotate<T>(items: readonly T[], index: number): T {
  return items[index % items.length]!;
}

function label(chapterCode: string, section: SectionCode, index: number): string {
  return `${SAMPLE_BODY_PREFIX} ${chapterCode} ${section}.${index + 1}`;
}

type QuestionInput = Prisma.QuestionCreateManyInput;

function base(
  concept: SampleConceptRef,
  createdById: string,
  index: number,
): Pick<QuestionInput, 'conceptId' | 'createdById' | 'difficulty' | 'source' | 'status'> {
  return {
    conceptId: concept.id,
    createdById,
    difficulty: rotate(DIFFICULTIES, index),
    source: QSource.SAMPLE,
    status: PubStatus.PUBLISHED,
  };
}

function buildOne(
  section: BlueprintSection,
  chapterCode: string,
  concept: SampleConceptRef,
  index: number,
  createdById: string,
): QuestionInput {
  const head = label(chapterCode, section.code, index);
  const common = base(concept, createdById, index);

  switch (section.type) {
    case 'FIB': {
      const answer = rotate(FIB_ANSWERS, index);
      return {
        ...common,
        type: QType.FIB,
        body: `${head} — ${concept.name}: the missing word is ____ .`,
        answerKey: answer,
        acceptedAnswers: answer === '<form>' ? ['<form >'] : [],
        marks: section.marksEach,
        explanation: `Sample explanation for ${concept.name}.`,
      };
    }

    case 'TF': {
      const truth = index % 2 === 0;
      return {
        ...common,
        type: QType.TF,
        body: `${head} — ${concept.name}: this statement about ${concept.name.toLowerCase()} is ${truth ? 'correct' : 'deliberately wrong'}.`,
        answerKey: truth,
        marks: section.marksEach,
        explanation: `Sample explanation for ${concept.name}.`,
      };
    }

    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3': {
      const correctCount = section.type === 'MCQ1' ? 1 : section.type === 'MCQ2' ? 2 : 3;
      const optionCount = section.type === 'MCQ1' ? 4 : section.type === 'MCQ2' ? 5 : 6;
      const offset = index % optionCount;
      const correct = Array.from(
        {length: correctCount},
        (_, n) => (offset + n * 2) % optionCount,
      ).sort((a, b) => a - b);
      const unique = [...new Set(correct)];
      // Keep exactly `correctCount` distinct indexes even when the stride wraps.
      let filler = 0;
      while (unique.length < correctCount) {
        if (!unique.includes(filler)) unique.push(filler);
        filler += 1;
      }
      unique.sort((a, b) => a - b);

      const options = Array.from(
        {length: optionCount},
        (_, n) =>
          `${concept.name} — option ${String.fromCharCode(65 + n)}${unique.includes(n) ? ' (correct)' : ''}`,
      );

      return {
        ...common,
        type: QType[section.type as 'MCQ1' | 'MCQ2' | 'MCQ3'],
        body: `${head} — ${concept.name}: choose ${correctCount === 1 ? 'the correct option' : `the ${correctCount} correct options`}.`,
        options,
        answerKey: correctCount === 1 ? unique[0]! : unique,
        marks: section.marksEach,
        explanation: `Sample explanation for ${concept.name}.`,
      };
    }

    case 'MATCH': {
      // One pair per bank item (D-16): body is the left item, answerKey the
      // right one, and `options.distractors` the wrong right-column items
      // this pair brings with it.
      return {
        ...common,
        type: QType.MATCH,
        body: `${head} — ${concept.name} (left item ${index + 1})`,
        answerKey: `${concept.name} (right item ${index + 1})`,
        options: {distractors: [`${concept.name} (distractor ${index + 1})`]},
        marks: 1,
        explanation: `Sample pair from ${concept.name}.`,
      };
    }

    case 'SHORT': {
      return {
        ...common,
        type: QType.SHORT,
        body: `${head} — ${concept.name}: explain ${concept.name.toLowerCase()} briefly.`,
        modelAnswer: `Sample model answer for ${concept.name}: a definition in one line, then one example.`,
        markingPoints: ['Definition stated — 1', 'One correct example — 1'],
        marks: section.marksEach,
      };
    }

    case 'CODE': {
      const language = section.code === 'Q8A' ? 'HTML' : section.language;
      const solution =
        language === 'HTML'
          ? '<html>\n  <body>\n    <!-- Sample solution -->\n  </body>\n</html>'
          : 'function sample() {\n  // Sample solution\n}';
      return {
        ...common,
        type: QType.CODE,
        body: `${head} — ${concept.name}: write a ${language} program (sample task ${index + 1}).`,
        codeLanguage: language,
        modelAnswer: solution,
        markingPoints: [
          'Correct structure — 1',
          'Required element present — 1',
          'Attributes correct — 1',
          'Output matches the task — 1',
          'Readable and complete — 1',
        ],
        marks: section.marksEach,
      };
    }

    default: {
      const unreachable: never = section;
      throw new Error(`Unknown blueprint section: ${JSON.stringify(unreachable)}`);
    }
  }
}

/**
 * Builds sample questions for one chapter: every cell the blueprint fills,
 * `repeats` times over, spread round-robin across the chapter's concepts.
 */
export function buildSampleQuestionsForChapter(options: {
  blueprint: Blueprint;
  chapterCode: string;
  concepts: SampleConceptRef[];
  createdById: string;
  repeats: number;
}): QuestionInput[] {
  const {blueprint, chapterCode, concepts, createdById, repeats} = options;
  if (concepts.length === 0) return [];

  const out: QuestionInput[] = [];

  for (const section of blueprint.sections) {
    const baseMarks = blueprint.matrix[chapterCode]?.[section.code] ?? 0;
    const optionalMarks = blueprint.optionalMatrix[chapterCode]?.[section.code] ?? 0;
    const needed = questionsForCell(section, baseMarks + optionalMarks);
    if (needed === 0) continue;

    const total = Math.ceil(needed) * repeats;
    for (let i = 0; i < total; i += 1) {
      out.push(buildOne(section, chapterCode, concepts[i % concepts.length]!, i, createdById));
    }
  }

  return out;
}
