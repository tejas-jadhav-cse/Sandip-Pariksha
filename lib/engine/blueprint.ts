/**
 * Board blueprint: the shape of the paper, and the rules that say a stored
 * blueprint is valid (spec §2.6).
 *
 * Pure — no database, no I/O. The super admin's blueprint editor (M4) and the
 * paper generator (M6) both run `validateBlueprint` before they trust a matrix.
 *
 * Nothing here hard-codes a chapter or a mark (spec §0.3): the only constants
 * are the eight question types and the arithmetic that must hold.
 */

export const SECTION_CODES = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8A', 'Q8B'] as const;
export type SectionCode = (typeof SECTION_CODES)[number];

export type BlueprintSection =
  | {
      code: 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5';
      type: 'FIB' | 'TF' | 'MCQ1' | 'MCQ2' | 'MCQ3';
      marksEach: number;
      count: number;
    }
  | {code: 'Q6'; type: 'MATCH'; marksEach: number; count: number; pairs: number}
  | {code: 'Q7'; type: 'SHORT'; marksEach: number; shown: number; attempt: number}
  | {code: 'Q8A' | 'Q8B'; type: 'CODE'; marksEach: number; options: number; language: string};

/** Marks a chapter contributes to each section. Absent key = 0. */
export type ChapterRow = Partial<Record<SectionCode, number>>;

export interface Blueprint {
  durationMin: number;
  totalMarks: number;
  sections: BlueprintSection[];
  /** chapterCode → marks per section, before OR options. */
  matrix: Record<string, ChapterRow>;
  /** chapterCode → the extra marks the chapter supplies for Q7/Q8 OR options. */
  optionalMatrix: Record<string, ChapterRow>;
}

export interface BlueprintIssue {
  section?: SectionCode;
  /** English, for logs and tests. Screens translate `code` with `values`. */
  message: string;
  /** A key under `syllabusAdmin.issue` in the message catalogues. */
  code: BlueprintIssueCode;
  values: Record<string, string | number>;
}

export type BlueprintIssueCode =
  | 'duplicate'
  | 'missing'
  | 'sectionShort'
  | 'optionalShort'
  | 'negative'
  | 'notWhole'
  | 'total'
  | 'unknownColumn'
  | 'duration';

export interface BlueprintReport {
  ok: boolean;
  /** Section code → marks the matrix actually supplies. */
  sectionTotals: Record<SectionCode, number>;
  /** Section code → marks the section is supposed to carry. */
  sectionTargets: Record<SectionCode, number>;
  optionalTotals: Record<SectionCode, number>;
  grandTotal: number;
  issues: BlueprintIssue[];
}

/**
 * Marks a section carries in the board paper.
 *
 * Q6 is the odd one: the paper shows a single match question, and a chapter's
 * matrix cell counts the PAIRS it contributes (1 mark each, D-16), so the
 * section's marks are `marksEach`, not `marksEach × count`.
 */
export function sectionMarks(section: BlueprintSection): number {
  switch (section.code) {
    case 'Q6':
      return section.marksEach;
    case 'Q7':
      return section.marksEach * section.attempt;
    case 'Q8A':
    case 'Q8B':
      return section.marksEach;
    default:
      return section.marksEach * section.count;
  }
}

/**
 * How many bank questions a matrix cell needs.
 *
 * Q6 cells count pairs, and each pair is its own one-mark bank item (D-16).
 * Everywhere else it is marks ÷ marks-per-question.
 */
export function questionsForCell(section: BlueprintSection, cellMarks: number): number {
  if (cellMarks <= 0) return 0;
  if (section.code === 'Q6') return cellMarks;
  return cellMarks / section.marksEach;
}

/** The extra marks a section offers on top of the paper total (Q7 and Q8 OR). */
export function optionalSectionMarks(section: BlueprintSection): number {
  switch (section.code) {
    case 'Q7':
      return section.marksEach * (section.shown - section.attempt);
    case 'Q8A':
    case 'Q8B':
      return section.marksEach * (section.options - 1);
    default:
      return 0;
  }
}

function emptyTotals(): Record<SectionCode, number> {
  return Object.fromEntries(SECTION_CODES.map((code) => [code, 0])) as Record<SectionCode, number>;
}

function sumColumn(matrix: Record<string, ChapterRow>, code: SectionCode): number {
  return Object.values(matrix).reduce((total, row) => total + (row[code] ?? 0), 0);
}

/**
 * Checks a blueprint the way spec §2.6 requires: every section's column sums
 * to that section's marks, the optional columns supply exactly the OR marks,
 * and the paper adds up to `totalMarks`.
 *
 * Returns the full arithmetic even when it fails, so the blueprint editor can
 * show which column is short rather than a bare "invalid".
 */
export function validateBlueprint(blueprint: Blueprint): BlueprintReport {
  const issues: BlueprintIssue[] = [];
  const sectionTotals = emptyTotals();
  const sectionTargets = emptyTotals();
  const optionalTotals = emptyTotals();

  const seen = new Set<string>();
  for (const section of blueprint.sections) {
    if (seen.has(section.code)) {
      issues.push({
        section: section.code,
        message: `Section ${section.code} appears twice.`,
        code: 'duplicate',
        values: {section: section.code},
      });
    }
    seen.add(section.code);
  }
  for (const code of SECTION_CODES) {
    if (!seen.has(code)) {
      issues.push({
        section: code,
        message: `Section ${code} is missing.`,
        code: 'missing',
        values: {section: code},
      });
    }
  }

  for (const section of blueprint.sections) {
    const code = section.code;
    sectionTargets[code] = sectionMarks(section);
    sectionTotals[code] = sumColumn(blueprint.matrix, code);
    optionalTotals[code] = sumColumn(blueprint.optionalMatrix, code);

    if (sectionTotals[code] !== sectionTargets[code]) {
      issues.push({
        section: code,
        message: `Section ${code} carries ${sectionTargets[code]} marks but the chapters supply ${sectionTotals[code]}.`,
        code: 'sectionShort',
        values: {section: code, target: sectionTargets[code], supplied: sectionTotals[code]},
      });
    }

    const optionalTarget = optionalSectionMarks(section);
    if (optionalTotals[code] !== optionalTarget) {
      issues.push({
        section: code,
        message: `Section ${code} offers ${optionalTarget} optional marks but the chapters supply ${optionalTotals[code]}.`,
        code: 'optionalShort',
        values: {section: code, target: optionalTarget, supplied: optionalTotals[code]},
      });
    }

    const cells = Object.entries(blueprint.matrix).map(
      ([chapter, row]) => [chapter, row[code] ?? 0] as const,
    );
    for (const [chapter, marks] of cells) {
      if (marks < 0) {
        issues.push({
          section: code,
          message: `${chapter} has negative marks in ${code}.`,
          code: 'negative',
          values: {chapter, section: code},
        });
        continue;
      }
      const needed = questionsForCell(section, marks);
      if (!Number.isInteger(needed)) {
        issues.push({
          section: code,
          message: `${chapter} has ${marks} marks in ${code}, which is not a whole number of ${section.marksEach}-mark questions.`,
          code: 'notWhole',
          values: {chapter, marks, section: code, each: section.marksEach},
        });
      }
    }
  }

  const grandTotal = SECTION_CODES.reduce((total, code) => total + sectionTotals[code], 0);
  if (grandTotal !== blueprint.totalMarks) {
    issues.push({
      message: `Paper totals ${grandTotal} marks, not ${blueprint.totalMarks}.`,
      code: 'total',
      values: {total: grandTotal, target: blueprint.totalMarks},
    });
  }

  const unknownSections = Object.values(blueprint.matrix).flatMap((row) =>
    Object.keys(row).filter((key) => !SECTION_CODES.includes(key as SectionCode)),
  );
  for (const key of new Set(unknownSections)) {
    issues.push({
      message: `Matrix has a column "${key}" that is not a section.`,
      code: 'unknownColumn',
      values: {column: key},
    });
  }

  if (blueprint.durationMin <= 0) {
    issues.push({message: 'Duration must be more than zero minutes.', code: 'duration', values: {}});
  }

  return {
    ok: issues.length === 0,
    sectionTotals,
    sectionTargets,
    optionalTotals,
    grandTotal,
    issues,
  };
}

/** Every chapter code the blueprint mentions, in matrix order. */
export function blueprintChapterCodes(blueprint: Blueprint): string[] {
  const codes = new Set<string>(Object.keys(blueprint.matrix));
  for (const code of Object.keys(blueprint.optionalMatrix)) codes.add(code);
  return [...codes];
}

/**
 * Marks a chapter is worth across the whole paper — used to weight the
 * readiness score and to sort "what to revise first" (spec §9.4, §14.2).
 */
export function chapterBoardMarks(blueprint: Blueprint, chapterCode: string): number {
  const row = blueprint.matrix[chapterCode] ?? {};
  return SECTION_CODES.reduce((total, code) => total + (row[code] ?? 0), 0);
}
