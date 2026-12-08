'use client';

import {useRef} from 'react';
import styles from './OtpInput.module.css';

const LENGTH = 6;

/**
 * Six separate digit boxes for the super admin's TOTP code
 * (design/AdminLogin.dc.html). Astryx has no one-time-code component.
 *
 * Typing a digit advances, Backspace in an empty box steps back, and pasting
 * a full code fills every box at once — the three things people actually do
 * with an authenticator code.
 */
export function OtpInput({
  value,
  onChange,
  legend,
  digitLabel,
  name,
  isDisabled = false,
}: {
  /** The code so far, 0–6 digits. */
  value: string;
  onChange: (next: string) => void;
  legend: string;
  /** Builds the accessible label for one box, e.g. (2) => "Digit 2". */
  digitLabel: (position: number) => string;
  /**
   * Submits the assembled code under this name. The boxes themselves are
   * unnamed — six one-character fields are a UI detail, and the server wants
   * one six-digit string.
   */
  name?: string;
  isDisabled?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);

  const digits = Array.from({length: LENGTH}, (_, index) => value[index] ?? '');

  function focusBox(index: number) {
    refs.current[Math.min(Math.max(index, 0), LENGTH - 1)]?.focus();
  }

  function setDigit(index: number, digit: string) {
    const next = digits.slice();
    next[index] = digit;
    onChange(next.join('').replace(/\s/g, ''));
  }

  function handleChange(index: number, raw: string) {
    const typed = raw.replace(/\D/g, '');
    if (!typed) {
      setDigit(index, '');
      return;
    }
    // Typing into a box that already holds a digit replaces it; a short paste
    // spreads rightwards from here.
    const incoming = digits[index] && typed.length > 1 ? typed.slice(-1) : typed;

    const next = digits.slice();
    for (let offset = 0; offset < incoming.length && index + offset < LENGTH; offset += 1) {
      next[index + offset] = incoming[offset] ?? '';
    }
    onChange(next.join(''));
    focusBox(index + incoming.length);
  }

  function handleKeyDown(index: number, event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && !digits[index]) {
      event.preventDefault();
      setDigit(index - 1, '');
      focusBox(index - 1);
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusBox(index - 1);
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusBox(index + 1);
    }
  }

  function handlePaste(event: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, LENGTH);
    if (!pasted) return;
    event.preventDefault();
    onChange(pasted);
    focusBox(pasted.length);
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{legend}</legend>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <div className={styles.boxes}>
        {digits.map((digit, index) => (
          <input
            // Position is the identity here: the boxes never reorder.
            key={index}
            ref={(element) => {
              refs.current[index] = element;
            }}
            className={styles.box}
            value={digit}
            onChange={(event) => handleChange(index, event.target.value)}
            onKeyDown={(event) => handleKeyDown(index, event)}
            onPaste={handlePaste}
            aria-label={digitLabel(index + 1)}
            inputMode="numeric"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            maxLength={LENGTH}
            disabled={isDisabled}
            spellCheck={false}
          />
        ))}
      </div>
    </fieldset>
  );
}
