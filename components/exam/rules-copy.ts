import type {useTranslations} from 'next-intl';

/**
 * Rule copy shared by the instructions page, the live lobby and the exam
 * screen, so the three never disagree (UI review, 19 Dec 2026). They used to:
 * "After 3 warnings" was written into the lobby and the exam banner whatever
 * limit the teacher had set, and the live instructions never said the paper
 * submits itself at the limit.
 */

/**
 * The board's answer-writing rules (spec §2.2). The examples are the board's
 * own notation: never translated (spec §0.7), and never passed through a
 * message as markup — `<form>` in a rich-text string is read as a tag.
 */
export const BOARD_RULES: readonly {key: string; example: string | null}[] = [
  {key: 'rule1', example: 'HTML'},
  {key: 'rule2', example: '<form>'},
  {key: 'rule3', example: '6'},
  {key: 'rule4', example: '#'},
  {key: 'rule5', example: '.jpg'},
  {key: 'rule6', example: null},
  {key: 'rule7', example: 'alt+p'},
];

type ExamT = ReturnType<typeof useTranslations<'exam'>>;

/** What leaving the paper costs, from the exam's own rules. */
export function integrityRule(
  t: ExamT,
  rules: {warningLimit: number; autoSubmitOnLimit: boolean},
): string {
  return rules.autoSubmitOnLimit
    ? t('integrityRuleSubmit', {limit: rules.warningLimit})
    : t('integrityRuleReport', {limit: rules.warningLimit});
}
