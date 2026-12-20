'use client';

import {type KeyboardEvent, Fragment, useId, useRef} from 'react';
import {useTranslations} from 'next-intl';
import type {BoardRow, BoardTab} from './board';
import styles from './Board.module.css';
import {EXAM_LAYOUT} from './layout';
import {type ExamAnswer, type ExamQuestionView, emptyAnswer, isAnswered} from './types';

/**
 * One tab of the paper, as the board's client lays it out (owner, 20 Dec
 * 2026): every question of the section in one scrolling list, a row each —
 * the number, the question in a grey box, the answer beside it (blanks,
 * true/false) or under it (options, the ANS: box) — and Submit at the end.
 * Q6 is the board's "Match The Following" with an answer box per letter.
 *
 * What the old one-question-at-a-time controls enforced still holds: Q4 and
 * Q5 refuse a third or fourth tick and say so with a live count; the code
 * box has no autocomplete or spellcheck, Tab indents and Esc then Tab
 * leaves; Enter in a blank moves to the next blank.
 */

export function BoardQuestions({
  tab,
  answers,
  onAnswer,
  onFocusQuestion,
  onSubmit,
  isDisabled,
}: {
  tab: BoardTab;
  answers: Record<string, ExamAnswer>;
  onAnswer: (question: ExamQuestionView, answer: ExamAnswer) => void;
  /** The question being worked on, for the time each one takes (spec §10.2). */
  onFocusQuestion: (question: ExamQuestionView) => void;
  onSubmit: () => void;
  isDisabled: boolean;
}) {
  const t = useTranslations('exam.board');
  const list = useRef<HTMLTableElement>(null);
  const submit = useRef<HTMLButtonElement>(null);

  // Enter in a blank: on to the next blank, then to Submit (spec §10.2).
  const nextBlank = (from: HTMLInputElement) => {
    const blanks = [...(list.current?.querySelectorAll<HTMLInputElement>('[data-blank]') ?? [])];
    const after = blanks[blanks.indexOf(from) + 1];
    if (after) after.focus();
    else submit.current?.focus();
  };

  const matchRow = tab.rows.find((row) => row.question.type === 'MATCH');
  if (matchRow) {
    return (
      <>
        <MatchQuestion
          row={matchRow}
          answer={answers[matchRow.question.questionId] ?? emptyAnswer(matchRow.question)}
          isDisabled={isDisabled}
          onFocus={() => onFocusQuestion(matchRow.question)}
          onAnswer={(next) => onAnswer(matchRow.question, next)}
        />
        <SubmitRow label={t('submit')} onSubmit={onSubmit} isDisabled={isDisabled} ref={submit} />
      </>
    );
  }

  return (
    <>
      <table className={styles.rows} ref={list}>
        <tbody>
          {tab.rows.map((row) => (
            <Fragment key={row.question.questionId}>
              {row.startsPart ? (
                <tr>
                  <td colSpan={3} className={styles.partRow}>
                    {t('part', {code: row.startsPart})}
                  </td>
                </tr>
              ) : null}
              {row.afterOr ? (
                <tr>
                  <td colSpan={3} className={styles.orRow}>
                    {t('or')}
                  </td>
                </tr>
              ) : null}
              <QuestionRow
                row={row}
                answer={answers[row.question.questionId] ?? emptyAnswer(row.question)}
                isDisabled={isDisabled}
                onFocus={() => onFocusQuestion(row.question)}
                onAnswer={(next) => onAnswer(row.question, next)}
                onEnter={nextBlank}
              />
            </Fragment>
          ))}
        </tbody>
      </table>
      <SubmitRow label={t('submit')} onSubmit={onSubmit} isDisabled={isDisabled} ref={submit} />
    </>
  );
}

function SubmitRow({
  label,
  onSubmit,
  isDisabled,
  ref,
}: {
  label: string;
  onSubmit: () => void;
  isDisabled: boolean;
  ref: React.Ref<HTMLButtonElement>;
}) {
  return (
    <div className={styles.submitRow}>
      <button
        ref={ref}
        type="button"
        className={styles.action}
        onClick={onSubmit}
        disabled={isDisabled}
      >
        {label}
      </button>
    </div>
  );
}

/** Q4 allows two ticks, Q5 three; nothing else is limited. */
function limitFor(question: ExamQuestionView): number | null {
  if (question.type === 'MCQ2') return 2;
  if (question.type === 'MCQ3') return 3;
  return null;
}

function QuestionRow({
  row,
  answer,
  isDisabled,
  onFocus,
  onAnswer,
  onEnter,
}: {
  row: BoardRow;
  answer: ExamAnswer;
  isDisabled: boolean;
  onFocus: () => void;
  onAnswer: (answer: ExamAnswer) => void;
  onEnter: (from: HTMLInputElement) => void;
}) {
  const t = useTranslations('exam.board');
  const tExam = useTranslations('exam');
  const {question} = row;
  const textId = useId();
  const answerName = t('answerFor', {row: row.label});
  const clear =
    isAnswered(answer) && !isDisabled ? (
      <button
        type="button"
        className={styles.clearLink}
        onClick={() => onAnswer(emptyAnswer(question))}
      >
        {t('clear')}
      </button>
    ) : null;

  const questionCells = (
    <>
      <th scope="row" className={styles.rowLabel}>
        {row.label}
      </th>
      <td className={styles.rowBody}>
        <div className={styles.questionBox} id={textId}>
          {question.body}
        </div>
      </td>
    </>
  );

  switch (question.type) {
    case 'FIB':
      return (
        <tr onFocusCapture={onFocus} data-question={question.questionId}>
          {questionCells}
          <td className={styles.rowAnswer}>
            <input
              data-blank
              className={styles.blank}
              aria-label={answerName}
              aria-describedby={textId}
              value={answer.kind === 'text' ? answer.value : ''}
              onChange={(event) => onAnswer({kind: 'text', value: event.target.value})}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                onEnter(event.currentTarget);
              }}
              disabled={isDisabled}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
            />
          </td>
        </tr>
      );

    case 'TF':
      return (
        <tr onFocusCapture={onFocus} data-question={question.questionId}>
          {questionCells}
          <td className={styles.rowAnswer}>
            <Options
              name={question.questionId}
              label={answerName}
              describedBy={textId}
              options={[tExam('true'), tExam('false')]}
              selected={answer.kind === 'bool' ? [answer.value ? 0 : 1] : []}
              multiple={false}
              isDisabled={isDisabled}
              onPick={(index) => onAnswer({kind: 'bool', value: index === 0})}
            />
            {clear}
          </td>
        </tr>
      );

    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3': {
      const chosen = answer.kind === 'choice' ? answer.indexes : [];
      const limit = limitFor(question);
      return (
        <>
          <tr onFocusCapture={onFocus} data-question={question.questionId}>
            {questionCells}
            <td className={styles.rowAnswer} aria-hidden="true" />
          </tr>
          <tr onFocusCapture={onFocus}>
            <td className={styles.rowLabel} />
            <td className={styles.rowBody} colSpan={2}>
              <Options
                name={question.questionId}
                label={answerName}
                describedBy={textId}
                options={question.options ?? []}
                selected={chosen}
                multiple={limit !== null}
                limit={limit ?? undefined}
                counter={
                  limit === null
                    ? undefined
                    : chosen.length >= limit
                      ? tExam('selectedFull', {count: chosen.length, limit})
                      : tExam('selectedOf', {count: chosen.length, limit})
                }
                isDisabled={isDisabled}
                onPick={(index) => {
                  if (limit === null) {
                    onAnswer({kind: 'choice', indexes: [index]});
                    return;
                  }
                  // The board's own limit, enforced where the student meets it.
                  const next = chosen.includes(index)
                    ? chosen.filter((entry) => entry !== index)
                    : chosen.length >= limit
                      ? chosen
                      : [...chosen, index];
                  onAnswer({kind: 'choice', indexes: next});
                }}
              />
              {clear}
            </td>
          </tr>
        </>
      );
    }

    default:
      // SHORT and CODE: the question, then "ANS:" and the box under it.
      return (
        <>
          <tr onFocusCapture={onFocus} data-question={question.questionId}>
            {questionCells}
            <td className={styles.rowAnswer} aria-hidden="true" />
          </tr>
          <tr onFocusCapture={onFocus}>
            <th scope="row" className={styles.rowLabel}>
              {t('ans')}
            </th>
            <td className={styles.rowBody} colSpan={2}>
              <Editor
                // A fresh editor per question: its line count and scroll
                // belong to the answer it shows.
                key={question.questionId}
                value={answer.kind === 'text' ? answer.value : ''}
                isCode={question.type === 'CODE'}
                isDisabled={isDisabled}
                label={answerName}
                describedBy={textId}
                keysHint={tExam('codeKeys')}
                onChange={(value) => onAnswer({kind: 'text', value})}
              />
            </td>
          </tr>
        </>
      );
  }
}

function Options({
  name,
  label,
  describedBy,
  options,
  selected,
  multiple,
  limit,
  counter,
  isDisabled,
  onPick,
}: {
  name: string;
  label: string;
  describedBy: string;
  options: readonly string[];
  selected: readonly number[];
  multiple: boolean;
  limit?: number;
  /** "1 of 2 selected", read out as it changes. */
  counter?: string;
  isDisabled: boolean;
  onPick: (index: number) => void;
}) {
  const full = multiple && limit !== undefined && selected.length >= limit;
  return (
    <div
      className={styles.optionBox}
      role={multiple ? 'group' : 'radiogroup'}
      aria-label={label}
      aria-describedby={describedBy}
    >
      {options.map((option, index) => {
        const on = selected.includes(index);
        // Really disabled, not just dimmed: an option the board does not
        // allow is not clickable. Ticked ones stay live so they can be unticked.
        const blocked = full && !on;
        return (
          <label
            key={index}
            className={`${styles.optionLine} ${blocked ? styles.optionLineOff : ''}`}
          >
            <input
              type={multiple ? 'checkbox' : 'radio'}
              name={name}
              checked={on}
              disabled={isDisabled || blocked}
              onChange={() => onPick(index)}
            />
            {option}
          </label>
        );
      })}
      {counter ? (
        <div
          className={`${styles.counter} ${full ? styles.counterFull : ''}`}
          aria-live="polite"
          data-testid="selection-count"
        >
          {counter}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Q6 as the board prints it: the left items A, B, C, D, the right items
 * numbered 1 … n beside them, and an answer box per letter taking the number.
 * The number is the right item's place in the shuffled column, which is
 * exactly what `picks` stores (one less).
 */
function MatchQuestion({
  row,
  answer,
  isDisabled,
  onFocus,
  onAnswer,
}: {
  row: BoardRow;
  answer: ExamAnswer;
  isDisabled: boolean;
  onFocus: () => void;
  onAnswer: (answer: ExamAnswer) => void;
}) {
  const t = useTranslations('exam.board');
  const pairs = row.question.pairs ?? [];
  const right = row.question.rightColumn ?? [];
  const picks = answer.kind === 'match' ? answer.picks : {};
  const letter = (index: number) => String.fromCharCode(65 + index);
  const lines = Math.max(pairs.length, right.length);

  return (
    <div className={styles.match} onFocusCapture={onFocus} data-question={row.question.questionId}>
      <div className={styles.matchTitle}>{t('matchTitle')}</div>
      <div className={styles.matchColumns}>
        {Array.from({length: lines}, (_, index) => (
          <Fragment key={index}>
            <div>{pairs[index] ? `${letter(index)}) ${pairs[index]!.left}` : ''}</div>
            <div>{right[index] ? `${index + 1}) ${right[index]}` : ''}</div>
          </Fragment>
        ))}
      </div>

      <div className={styles.matchAnswers}>
        <div style={{gridColumn: '1 / -1'}}>{t('answer')}</div>
        {pairs.map((pair, index) => {
          const pick = picks[pair.questionId];
          return (
            <Fragment key={pair.questionId}>
              <label htmlFor={`match-${pair.questionId}`}>{`${letter(index)}:-`}</label>
              <input
                id={`match-${pair.questionId}`}
                className={styles.matchInput}
                inputMode="numeric"
                maxLength={2}
                aria-label={`${letter(index)}) ${pair.left}`}
                value={pick === null || pick === undefined ? '' : String(pick + 1)}
                disabled={isDisabled}
                onChange={(event) => {
                  const text = event.target.value.replace(/\D/g, '');
                  const number = text === '' ? null : Number(text);
                  const valid = number !== null && number >= 1 && number <= right.length;
                  onAnswer({
                    kind: 'match',
                    picks: {...picks, [pair.questionId]: valid ? number - 1 : null},
                  });
                }}
                autoComplete="off"
              />
            </Fragment>
          );
        })}
      </div>
      <div className={styles.matchHint}>{t('matchHint', {count: right.length})}</div>
    </div>
  );
}

const INDENT = '  ';

/**
 * Inserts text where the caret is, as typing would. `insertText` keeps the
 * browser's undo history and fires the input event React listens for;
 * `setRangeText` is the fallback.
 */
function typeInto(box: HTMLTextAreaElement, text: string, onChange: (value: string) => void) {
  box.focus();
  const typed =
    typeof document.execCommand === 'function' && document.execCommand('insertText', false, text);
  if (!typed) {
    box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end');
    onChange(box.value);
  }
}

/** The lines the selection touches: [start of the first, end of the last]. */
function lineBlock(value: string, from: number, to: number): [number, number] {
  const start = value.lastIndexOf('\n', from - 1) + 1;
  const newline = value.indexOf('\n', to > from && value[to - 1] === '\n' ? to - 1 : to);
  return [start, newline === -1 ? value.length : newline];
}

function Editor({
  value,
  isCode,
  isDisabled,
  label,
  describedBy,
  keysHint,
  onChange,
}: {
  value: string;
  isCode: boolean;
  isDisabled: boolean;
  label: string;
  describedBy: string;
  keysHint: string;
  onChange: (value: string) => void;
}) {
  const hintId = useId();
  const numbers = useRef<HTMLDivElement>(null);
  // Esc, then Tab, leaves the editor: Tab alone indents (spec §10.1), and a
  // keyboard user must still be able to get out.
  const escaped = useRef(false);
  const lineCount = Math.max(EXAM_LAYOUT.codeLines, value.split('\n').length);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!isCode) return;
    if (event.key === 'Escape') {
      escaped.current = true;
      return;
    }
    if (event.key !== 'Tab' || escaped.current) {
      escaped.current = false;
      return;
    }
    event.preventDefault();
    const box = event.currentTarget;
    const {selectionStart: from, selectionEnd: to} = box;
    const multiLine = value.slice(from, to).includes('\n');

    if (!event.shiftKey && !multiLine) {
      typeInto(box, INDENT, onChange);
      return;
    }

    // Shift+Tab outdents; Tab over several lines indents them all.
    const [start, end] = lineBlock(value, from, to);
    const lines = value.slice(start, end).split('\n');
    const changed = lines
      .map((line) =>
        event.shiftKey ? line.replace(new RegExp(`^ {1,${INDENT.length}}`), '') : INDENT + line,
      )
      .join('\n');
    if (changed === value.slice(start, end)) return;
    box.setSelectionRange(start, end);
    typeInto(box, changed, onChange);
    box.setSelectionRange(start, start + changed.length);
  };

  return (
    <>
      <div className={styles.editor}>
        {isCode ? (
          <div aria-hidden="true" className={styles.lineNumbers} ref={numbers}>
            {Array.from({length: lineCount}, (_, index) => index + 1).join('\n')}
          </div>
        ) : null}
        <textarea
          className={`${styles.editorBox} ${isCode ? styles.editorCode : ''}`}
          aria-label={label}
          aria-describedby={isCode ? `${describedBy} ${hintId}` : describedBy}
          value={value}
          disabled={isDisabled}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onScroll={(event) => {
            if (numbers.current) numbers.current.scrollTop = event.currentTarget.scrollTop;
          }}
          // Code keeps its lines whole, so each number sits beside its line.
          wrap={isCode ? 'off' : 'soft'}
          // No help of any kind in an exam answer (spec §10.1).
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          data-gramm="false"
        />
      </div>
      {isCode ? (
        <div id={hintId} className={styles.editorHint}>
          {keysHint}
        </div>
      ) : null}
    </>
  );
}
