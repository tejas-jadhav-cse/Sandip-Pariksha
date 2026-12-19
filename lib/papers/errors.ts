/**
 * Why a paper action was refused (D-126); a message key under `papers.error`.
 * Its own module so the papers service and the paper builder can both throw
 * it without importing each other.
 */
export type PaperErrorCode =
  | 'courseGone'
  | 'uploadGone'
  | 'fixFile'
  | 'paperGone'
  | 'satPaper'
  | 'liveExamUses'
  | 'invalidDetails'
  // The paper builder
  | 'noBlueprint'
  | 'notEditable'
  | 'incomplete'
  | 'badSlots';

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
