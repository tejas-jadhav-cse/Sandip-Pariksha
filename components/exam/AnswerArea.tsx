'use client';

import {type KeyboardEvent, useId, useRef} from 'react';
import {useTranslations} from 'next-intl';
import {EXAM_LAYOUT} from './layout';
import styles from './Exam.module.css';
import type {ExamAnswer, ExamQuestionView} from './types';

/**
 * The answer area, one control per question type (spec §10.1).
 *
 * Hand-built rather than Astryx inputs, and deliberately: this screen is a
 * copy of the board's exam client, and a student who has practised clicking a
 * row-shaped option here has to find the same thing in February. The controls
 * still carry the right ARIA roles, so a keyboard and a screen reader work.
 *
 * Three things the board's own paper requires are enforced here rather than
 * only in the marking: Q4 and Q5 refuse a third or fourth selection (and say
 * so, with a live count), the code box has no autocomplete, spellcheck or
 * autocapitalise, and Tab inserts two spaces instead of leaving the editor —
 * with Esc then Tab as the way out, so a keyboard user is never trapped.
 */

const OPTION_KEYS = 'ABCDEFGH';

export function AnswerArea({
  question,
  answer,
  onAnswer,
  onEnter,
  limit,
  isDisabled,
}: {
  question: ExamQuestionView;
  answer: ExamAnswer;
  onAnswer: (answer: ExamAnswer) => void;
  /** Enter in a blank: Save and next (spec §10.2). */
  onEnter: () => void;
  /** Q4 allows two, Q5 three; null elsewhere. */
  limit: number | null;
  isDisabled: boolean;
}) {
  const t = useTranslations('exam');
  const blankId = useId();

  switch (question.type) {
    case 'FIB':
      return (
        <div className={styles.blankField}>
          <label htmlFor={blankId} className={styles.hint}>
            {t('yourAnswer')}
          </label>
          <input
            id={blankId}
            className={styles.blankInput}
            value={answer.kind === 'text' ? answer.value : ''}
            onChange={(event) => onAnswer({kind: 'text', value: event.target.value})}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              onEnter();
            }}
            disabled={isDisabled}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        </div>
      );

    case 'TF':
      return (
        <Choices
          options={[t('true'), t('false')]}
          selected={answer.kind === 'bool' ? [answer.value ? 0 : 1] : []}
          multiple={false}
          hint={t('selectOne')}
          isDisabled={isDisabled}
          onPick={(index) => onAnswer({kind: 'bool', value: index === 0})}
        />
      );

    case 'MCQ1':
      return (
        <Choices
          options={question.options ?? []}
          selected={answer.kind === 'choice' ? answer.indexes : []}
          multiple={false}
          hint={t('selectOne')}
          isDisabled={isDisabled}
          onPick={(index) => onAnswer({kind: 'choice', indexes: [index]})}
        />
      );

    case 'MCQ2':
    case 'MCQ3': {
      const chosen = answer.kind === 'choice' ? answer.indexes : [];
      const allowed = limit ?? 2;
      return (
        <Choices
          options={question.options ?? []}
          selected={chosen}
          multiple
          limit={allowed}
          hint={t('selectExactly', {count: allowed})}
          counter={
            chosen.length >= allowed
              ? t('selectedFull', {count: chosen.length, limit: allowed})
              : t('selectedOf', {count: chosen.length, limit: allowed})
          }
          isDisabled={isDisabled}
          onPick={(index) => {
            // The board's own limit, enforced where the student meets it.
            const next = chosen.includes(index)
              ? chosen.filter((entry) => entry !== index)
              : chosen.length >= allowed
                ? chosen
                : [...chosen, index];
            onAnswer({kind: 'choice', indexes: next});
          }}
        />
      );
    }

    case 'MATCH': {
      const picks = answer.kind === 'match' ? answer.picks : {};
      const right = question.rightColumn ?? [];
      return (
        <div className={styles.matchGrid}>
          <div className={styles.columnHead}>{t('columnA')}</div>
          <div className={styles.columnHead}>{t('columnB')}</div>
          {(question.pairs ?? []).map((pair) => (
            <Pair
              key={pair.questionId}
              left={pair.left}
              value={picks[pair.questionId] ?? null}
              right={right}
              placeholder={t('choose')}
              isDisabled={isDisabled}
              onPick={(index) =>
                onAnswer({kind: 'match', picks: {...picks, [pair.questionId]: index}})
              }
            />
          ))}
        </div>
      );
    }

    default:
      return (
        <Editor
          // A fresh editor per question: its line count and scroll belong to
          // the answer it shows.
          key={question.questionId}
          value={answer.kind === 'text' ? answer.value : ''}
          isCode={question.type === 'CODE'}
          isDisabled={isDisabled}
          label={t('yourAnswer')}
          keysHint={t('codeKeys')}
          onChange={(value) => onAnswer({kind: 'text', value})}
        />
      );
  }
}

function Choices({
  options,
  selected,
  multiple,
  limit,
  hint,
  counter,
  isDisabled,
  onPick,
}: {
  options: readonly string[];
  selected: readonly number[];
  multiple: boolean;
  limit?: number;
  hint: string;
  /** "1 of 2 selected", read out as it changes. */
  counter?: string;
  isDisabled: boolean;
  onPick: (index: number) => void;
}) {
  const full = multiple && limit !== undefined && selected.length >= limit;

  return (
    <>
      <div className={styles.hint}>{hint}</div>
      <div className={styles.optionList} role={multiple ? 'group' : 'radiogroup'}>
        {options.map((option, index) => {
          const on = selected.includes(index);
          const blocked = full && !on;
          return (
            <button
              key={index}
              type="button"
              role={multiple ? 'checkbox' : 'radio'}
              aria-checked={on}
              // Really disabled, not just dimmed: an option the board does not
              // allow should not be clickable, focusable or read out as
              // available. The ones already ticked stay live so they can be
              // unticked.
              disabled={isDisabled || blocked}
              onClick={() => onPick(index)}
              className={`${styles.option} ${on ? styles.optionOn : ''} ${
                blocked ? styles.optionFull : ''
              }`}
            >
              <span
                aria-hidden="true"
                className={`${styles.optionMark} ${
                  multiple ? styles.markSquare : styles.markRound
                }`}
              >
                {on ? (multiple ? '✓' : '●') : ''}
              </span>
              <span className={styles.optionKey}>{OPTION_KEYS[index]}</span>
              {option}
            </button>
          );
        })}
      </div>
      {counter ? (
        <div
          className={`${styles.hint} ${full ? styles.hintStrong : ''}`}
          aria-live="polite"
          data-testid="selection-count"
        >
          {counter}
        </div>
      ) : null}
    </>
  );
}

function Pair({
  left,
  value,
  right,
  placeholder,
  isDisabled,
  onPick,
}: {
  left: string;
  value: number | null;
  right: readonly string[];
  placeholder: string;
  isDisabled: boolean;
  onPick: (index: number | null) => void;
}) {
  return (
    <>
      <div className={styles.matchLeft}>{left}</div>
      <select
        className={styles.matchSelect}
        aria-label={left}
        value={value === null ? '' : String(value)}
        disabled={isDisabled}
        onChange={(event) => onPick(event.target.value === '' ? null : Number(event.target.value))}
      >
        <option value="">{placeholder}</option>
        {right.map((item, index) => (
          <option key={index} value={String(index)}>
            {item}
          </option>
        ))}
      </select>
    </>
  );
}

const INDENT = '  ';

/**
 * Inserts text where the caret is, as typing would. `insertText` keeps the
 * browser's undo history (Ctrl+Z undoes a Tab like any keystroke) and fires
 * the input event React listens for; `setRangeText` is the fallback.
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
  keysHint,
  onChange,
}: {
  value: string;
  isCode: boolean;
  isDisabled: boolean;
  label: string;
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
    <div className={styles.editorField}>
      <div className={styles.editor}>
        {isCode ? (
          <div aria-hidden="true" className={styles.lineNumbers} ref={numbers}>
            {Array.from({length: lineCount}, (_, index) => index + 1).join('\n')}
          </div>
        ) : null}
        <textarea
          className={`${styles.editorBox} ${isCode ? styles.editorCode : ''}`}
          aria-label={label}
          aria-describedby={isCode ? hintId : undefined}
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
        <div id={hintId} className={styles.hint}>
          {keysHint}
        </div>
      ) : null}
    </div>
  );
}
