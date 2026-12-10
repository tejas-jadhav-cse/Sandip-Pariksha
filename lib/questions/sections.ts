import {
  type Blueprint,
  type BlueprintSection,
  type SectionCode,
  SECTION_CODES,
} from '../engine/blueprint';
import type {QuestionTypeCode} from './definition';

/**
 * Which section of the board paper a question type belongs to, and what one is
 * worth (spec §2.1).
 *
 * The marks are read out of the stream's blueprint rather than written here.
 * Spec §0.3 is blunt about it: the only hard-coded domain constants are the
 * eight types and the scoring rules. A board that moves Q4 to three marks
 * should mean an edit in the blueprint editor, not a release.
 */

/** CODE sits in two sections; the language says which one a question fills. */
export const SECTIONS_FOR_TYPE: Record<QuestionTypeCode, readonly SectionCode[]> = {
  FIB: ['Q1'],
  TF: ['Q2'],
  MCQ1: ['Q3'],
  MCQ2: ['Q4'],
  MCQ3: ['Q5'],
  MATCH: ['Q6'],
  SHORT: ['Q7'],
  CODE: ['Q8A', 'Q8B'],
};

export function sectionsForType(type: QuestionTypeCode): readonly SectionCode[] {
  return SECTIONS_FOR_TYPE[type];
}

export function typeForSection(code: SectionCode): QuestionTypeCode {
  const found = (Object.keys(SECTIONS_FOR_TYPE) as QuestionTypeCode[]).find((type) =>
    SECTIONS_FOR_TYPE[type].includes(code),
  );
  // Every section code is covered above; the fallback keeps the signature total.
  return found ?? 'FIB';
}

function sectionOf(blueprint: Blueprint, code: SectionCode): BlueprintSection | undefined {
  return blueprint.sections.find((section) => section.code === code);
}

/**
 * What one question of this type is worth in this stream's paper.
 *
 * A Q6 pair is one mark whatever the section carries, because the section's
 * four marks are four separate bank items (D-16).
 *
 * `null` when the blueprint does not describe the section at all — an unusual
 * blueprint, but a question saved with a guessed mark would be worse than one
 * the importer refuses with a reason.
 */
export function marksForType(
  blueprint: Blueprint,
  type: QuestionTypeCode,
  codeLanguage?: string | null,
): number | null {
  if (type === 'MATCH') {
    return sectionOf(blueprint, 'Q6') ? 1 : null;
  }

  if (type === 'CODE') {
    const wanted = (codeLanguage ?? '').trim().toUpperCase();
    const parts = ['Q8A', 'Q8B'] as const;
    const matching = parts
      .map((code) => sectionOf(blueprint, code))
      .filter((section): section is BlueprintSection => section !== undefined);
    if (matching.length === 0) return null;

    // Q8A is always HyperText Markup Language; Q8B is JavaScript for Science
    // and HTML again for Commerce (§2.3, §2.4). Both parts are worth the same
    // five marks, so the language only has to pick a section that exists.
    const byLanguage = matching.find(
      (section) => section.type === 'CODE' && section.language.toUpperCase() === wanted,
    );
    return (byLanguage ?? matching[0])!.marksEach;
  }

  const [code] = sectionsForType(type);
  const section = code ? sectionOf(blueprint, code) : undefined;
  return section ? section.marksEach : null;
}

/**
 * The marks a Q7 or Q8 marking scheme has to add up to.
 *
 * Same number as `marksForType`; named separately because the rule it enforces
 * is a different one — a rubric that does not come to the question's marks is a
 * checking screen where no combination of ticks reaches full marks.
 */
export function markingPointsTotal(
  blueprint: Blueprint,
  type: QuestionTypeCode,
  codeLanguage?: string | null,
): number | null {
  if (type !== 'SHORT' && type !== 'CODE') return null;
  return marksForType(blueprint, type, codeLanguage);
}

/** Every section a blueprint describes, in paper order. */
export function sectionsInOrder(blueprint: Blueprint): BlueprintSection[] {
  const byCode = new Map(blueprint.sections.map((section) => [section.code, section]));
  return SECTION_CODES.map((code) => byCode.get(code)).filter(
    (section): section is BlueprintSection => section !== undefined,
  );
}
