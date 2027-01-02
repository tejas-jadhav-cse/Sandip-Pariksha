/**
 * Why a paper action was refused (D-126); a message key under `papers.error`.
 * Its own module so the papers service and the paper generator can both throw
 * it without importing each other.
 */
export type PaperErrorCode =
  | 'courseGone'
  | 'paperGone'
  | 'satPaper'
  | 'liveExamUses'
  | 'invalidDetails'
  // Generating a paper (D-171)
  | 'noBlueprint'
  | 'emptyRecipe'
  | 'bankChanged'
  // A half-filled draft from the old paper builder
  | 'incomplete';

/**
 * A refusal a teacher can act on. `code` (with `values`) lets the screen say
 * it in the teacher's language; the English message is for the upload route,
 * logs and tests.
 */
export class PaperError extends Error {
  constructor(
    message: string,
    readonly code: PaperErrorCode = 'invalidDetails',
    readonly values: Record<string, string | number> = {},
  ) {
    super(message);
  }
}
