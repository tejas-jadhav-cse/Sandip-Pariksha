'use client';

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
 * only in the marking: Q4 and Q5 refuse a third or fourth selection, the code
 * box has no autocomplete, spellcheck or autocapitalise, and Tab inserts two
 * spaces instead of leaving the editor.
 */

const OPTION_KEYS = 'ABCDEFGH';

export function AnswerArea({
  question,
  answer,
  onAnswer,
  limit,
  isDisabled,
}: {
  question: ExamQuestionView;
  answer: ExamAnswer;
  onAnswer: (answer: ExamAnswer) => void;
  /** Q4 allows two, Q5 three; null elsewhere. */
  limit: number | null;
  isDisabled: boolean;
}) {
  const t = useTranslations('exam');

  switch (question.type) {
    case 'FIB':
      return (
        <label className={styles.hint}>
          {t('yourAnswer')}
          <input
            className={styles.blankInput}
            style={{display: 'block', marginTop: 6}}
            value={answer.kind === 'text' ? answer.value : ''}
            onChange={(event) => onAnswer({kind: 'text', value: event.target.value})}
            disabled={isDisabled}
            autoComplete="off"
            spellCheck={false}
            aria-label={t('yourAnswer')}
          />
        </label>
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
          value={answer.kind === 'text' ? answer.value : ''}
          isCode={question.type === 'CODE'}
          isDisabled={isDisabled}
          label={t('yourAnswer')}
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
  isDisabled,
  onPick,
}: {
  options: readonly string[];
  selected: readonly number[];
  multiple: boolean;
  limit?: number;
  hint: string;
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

function Editor({
  value,
  isCode,
  isDisabled,
  label,
  onChange,
}: {
  value: string;
  isCode: boolean;
  isDisabled: boolean;
  label: string;
  onChange: (value: string) => void;
}) {
  const lines = Array.from({length: EXAM_LAYOUT.codeLines}, (_, index) => index + 1).join('\n');

  return (
    <div className={styles.editor}>
      {isCode ? (
        <div aria-hidden="true" className={styles.lineNumbers}>
          {lines}
        </div>
      ) : null}
      <textarea
        className={`${styles.editorBox} ${isCode ? styles.editorCode : ''}`}
        aria-label={label}
        value={value}
        disabled={isDisabled}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // Tab inserts two spaces rather than leaving the box (spec §10.1).
          if (!isCode || event.key !== 'Tab') return;
          event.preventDefault();
          const box = event.currentTarget;
          const {selectionStart, selectionEnd} = box;
          onChange(`${value.slice(0, selectionStart)}  ${value.slice(selectionEnd)}`);
          requestAnimationFrame(() => {
            box.selectionStart = box.selectionEnd = selectionStart + 2;
          });
        }}
        // No help of any kind in an exam answer (spec §10.1).
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        data-gramm="false"
      />
    </div>
  );
}
