import type {Draft} from '../../components/practice/types';

/**
 * Whether a practice answer is ready to check (v2 §4). Pure.
 *
 * A match needs every item matched, as the board's Q6 does: checking one of
 * four marked the other three wrong. A question the student cannot answer is
 * skipped instead — not answered, so not wrong.
 */
export function isAnswered(draft: Draft): boolean {
  switch (draft.kind) {
    case 'text':
      return draft.value.trim().length > 0;
    case 'bool':
      return draft.value !== null;
    case 'choice':
      return draft.indexes.length > 0;
    case 'match': {
      const picks = Object.values(draft.picks);
      return picks.length > 0 && picks.every((pick) => pick !== null && pick !== undefined);
    }
    default:
      return false;
  }
}
