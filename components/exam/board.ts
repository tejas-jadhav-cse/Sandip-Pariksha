import type {CSSProperties} from 'react';
import {BOARD_COLOURS, BOARD_LAYOUT, EXAM_LAYOUT} from './layout';
import {requiredIn} from './progress';
import {type ExamAnswer, type ExamQuestionView, type ExamSectionView, isAnswered} from './types';

/**
 * How the board's exam client arranges a paper (owner, 20 Dec 2026, from the
 * MSBSHSE IT exam screenshots), as pure functions the screen and the tests
 * share.
 *
 * The board shows eight tabs, Q1 to Q8. Our paper keeps Q8's two parts apart
 * (Q8A HTML, Q8B JavaScript or HTML, each with two OR options) because they
 * are marked apart; on the screen they are one "Q8" tab of four rows, as on
 * the board. Inside a tab the questions are numbered again from 1.
 */

export interface BoardRow {
  question: ExamQuestionView;
  /** "Q1", "Q2" … within the tab. */
  label: string;
  /** The real section, for counting (Q8A and Q8B stay apart). */
  section: ExamSectionView;
  /** Index inside its real section. */
  indexInSection: number;
  /** This row is an OR option after the first in its part: an OR line goes above it. */
  afterOr: boolean;
  /** First row of Q8's second part: a part line goes above it. */
  startsPart: string | null;
}

export interface BoardTab {
  /** Q1 … Q8. */
  code: string;
  /** The real sections in this tab: one, or Q8A and Q8B. */
  sections: ExamSectionView[];
  rows: BoardRow[];
}

/** The board's colours and sizes, as the custom properties Board.module.css reads. */
export function boardVars(): CSSProperties {
  const c = BOARD_COLOURS;
  return {
    '--board-band': `${BOARD_LAYOUT.bandHeight}px`,
    '--board-status': `${BOARD_LAYOUT.statusWidth}px`,
    '--board-squares': BOARD_LAYOUT.squaresPerRow,
    '--board-editor': `${EXAM_LAYOUT.editorHeight}px`,
    '--board-band-bg': c.band,
    '--board-band-text': c.bandText,
    '--board-demo': c.demo,
    '--board-clock-label': c.clockLabel,
    '--board-clock-label-text': c.clockLabelText,
    '--board-clock-value': c.clockValue,
    '--board-page': c.page,
    '--board-panel': c.panel,
    '--board-question': c.questionBox,
    '--board-rule': c.rule,
    '--board-title': c.title,
    '--board-marks': c.marks,
    '--board-current-section': c.currentSection,
    '--board-section-button': c.sectionButton,
    '--board-action': c.action,
    '--board-action-border': c.actionBorder,
    '--board-start': c.start,
    '--board-start-border': c.startBorder,
    '--board-note-red': c.noteRed,
    '--board-note-green': c.noteGreen,
    '--board-note-purple': c.notePurple,
    '--board-date': c.dateRed,
  } as CSSProperties;
}

/** The paper as the board's tabs. */
export function boardTabs(sections: readonly ExamSectionView[]): BoardTab[] {
  const tabs: BoardTab[] = [];
  for (const section of sections) {
    const code = section.code.startsWith('Q8') ? 'Q8' : section.code;
    let tab = tabs.find((entry) => entry.code === code);
    if (!tab) {
      tab = {code, sections: [], rows: []};
      tabs.push(tab);
    }
    const isSecondPart = tab.sections.length > 0;
    tab.sections.push(section);
    section.questions.forEach((question, index) => {
      tab!.rows.push({
        question,
        label: `Q${tab!.rows.length + 1}`,
        section,
        indexInSection: index,
        afterOr: question.orGroup !== null && index > 0,
        startsPart: isSecondPart && index === 0 ? section.code : null,
      });
    });
  }
  return tabs;
}

/** The board's tab titles: "Question No 1. FILL IN THE BLANKS". */
export const BOARD_TAB_TITLE_KEYS: Record<string, string> = {
  Q1: 'fib',
  Q2: 'tf',
  Q3: 'mcq1',
  Q4: 'mcq2',
  Q5: 'mcq3',
  Q6: 'match',
  Q7: 'short',
  Q8: 'code',
};

/**
 * "10 x 1 = 10 Marks": what the tab is worth, counted the board's way — the
 * answers that count, times the marks each. Q7 counts any N; each Q8 part
 * counts one option; a match question counts its pairs.
 */
export function marksLine(
  tab: BoardTab,
  shortAttempt: number,
): {count: number; each: number; total: number} | null {
  let count = 0;
  let total = 0;
  let each = 0;
  for (const section of tab.sections) {
    const first = section.questions[0];
    if (!first) continue;
    if (first.pairs && first.pairs.length > 0) {
      count += first.pairs.length;
      each = first.pairs[0]!.marks;
      total += first.pairs.reduce((sum, pair) => sum + pair.marks, 0);
      continue;
    }
    const required = requiredIn(section, shortAttempt);
    count += required;
    each = first.marks;
    total += required * first.marks;
  }
  return count > 0 ? {count, each, total} : null;
}

/** Green once answered, red until then — the board's two colours. */
export function rowColour(answer: ExamAnswer | undefined): string {
  return isAnswered(answer ?? {kind: 'none'}) ? BOARD_COLOURS.squareOn : BOARD_COLOURS.squareOff;
}

/**
 * "Ans File Size : 231 Bytes": the size of what the student has written, as
 * the board's client shows the size of its answer file. Blank answers weigh
 * nothing, so it grows as the paper fills.
 */
export function answerBytes(answers: Record<string, ExamAnswer>): number {
  const written = Object.entries(answers).filter(([, answer]) => isAnswered(answer));
  if (written.length === 0) return 0;
  return new TextEncoder().encode(JSON.stringify(Object.fromEntries(written))).length;
}

/** "MOCK_PAPER", "MODEL_PAPER" … or the live exam's code, upper-cased. */
export function paperIdLabel(kind: string, liveCode: string | null): string {
  if (liveCode) return liveCode.toUpperCase();
  switch (kind) {
    case 'FULL_MOCK':
      return 'MOCK_PAPER';
    case 'CUSTOM':
      return 'CUSTOM_PAPER';
    case 'MODEL':
      return 'MODEL_PAPER';
    case 'PYQ':
      return 'PYQ_PAPER';
    case 'SERIES':
      return 'SERIES_PAPER';
    default:
      return `${kind}_PAPER`;
  }
}

/** The right-hand column of a match question, numbered "1)", "2)" … */
export function matchNumber(text: string): number | null {
  const value = Number(text.trim());
  return Number.isInteger(value) && value >= 1 ? value : null;
}
