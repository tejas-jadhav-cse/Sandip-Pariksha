'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {TextInput} from '@astryxdesign/core/TextInput';
import {isTypedCodeComplete, normaliseExamCode} from '@/lib/live/code-format';
import {appHref} from '@landing/lib/config';

/**
 * "Have a test code?" (D-167): the sign-in page's join box (components/live/
 * JoinCodeForm.tsx), compact. The same code rules (lib/live/code-format.ts)
 * enable Join and normalise what was typed, then the LMS's /join/<code> takes
 * over: sign-in, then the exam. The code alone admits nobody.
 */
export function JoinCode({
  strings,
}: {
  strings: {label: string; placeholder: string; hint: string; submit: string};
}) {
  const [code, setCode] = useState('');
  const isReady = isTypedCodeComplete(code);

  return (
    <form
      className="lp-join"
      onSubmit={(event) => {
        event.preventDefault();
        if (isReady) window.location.assign(appHref(`/join/${normaliseExamCode(code)}`));
      }}
    >
      <span className="lp-join-field">
        <TextInput
          label={strings.label}
          description={strings.hint}
          placeholder={strings.placeholder}
          value={code}
          onChange={setCode}
          autoComplete="off"
          autoCapitalize="none"
          hasAutoCorrect={false}
          hasSpellCheck={false}
          enterKeyHint="go"
          size="lg"
          width="100%"
        />
      </span>
      <Button
        type="submit"
        label={strings.submit}
        variant="secondary"
        size="lg"
        isDisabled={!isReady}
      />
    </form>
  );
}
