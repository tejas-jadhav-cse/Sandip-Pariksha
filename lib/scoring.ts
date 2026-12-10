import {type ScoringRules} from './engine/score';
import {getSetting} from './settings';

/**
 * The marking rules in force, read from `Setting` (spec §9.2).
 *
 * `lib/engine/score.ts` is pure and takes the rules as an argument; this is
 * the one place that fetches them, so a scoring path that forgets to pass them
 * falls back to the documented defaults rather than to whatever the database
 * happens to hold.
 *
 * Settings are cached for a minute inside `getSetting`, which is the right
 * window here: a super admin changing the Q7 rule mid-exam would be a strange
 * thing to do, and a minute of the old rule is better than a database round
 * trip per answer at three hundred students.
 */
export async function scoringRules(): Promise<ScoringRules> {
  const [mcqWrongOptionZeroes, mcqPartialCredit, q7Counted, ignoreTrailingPunctuation] =
    await Promise.all([
      getSetting('scoring.mcqWrongOptionZeroes'),
      getSetting('scoring.mcqPartialCredit'),
      getSetting('scoring.q7Counted'),
      getSetting('normalisation.ignoreTrailingPunctuation'),
    ]);

  return {
    mcqWrongOptionZeroes,
    mcqPartialCredit,
    q7Counted: q7Counted === 'BEST' ? 'BEST' : 'FIRST_ATTEMPTED',
    ignoreTrailingPunctuation,
  };
}
