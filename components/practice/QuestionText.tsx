'use client';

import {Code} from '@astryxdesign/core/Code';
import {bodyParts, questionImageUrl} from '@/lib/practice/body';
import styles from './QuestionText.module.css';

/**
 * A question's text, or one of its options, with its `code` spans set as
 * code and its diagrams drawn (spec §13.2). Built from parts, never from
 * HTML, so nothing in a question can become markup on the page.
 */
export function QuestionText({questionId, text}: {questionId: string; text: string}) {
  return (
    <>
      {bodyParts(text).map((part, index) =>
        part.kind === 'text' ? (
          part.text
        ) : part.kind === 'code' ? (
          <Code key={index} size="inherit">
            {part.text}
          </Code>
        ) : (
          // A diagram from the question's own image route, which checks that
          // this student may see the question. A plain <img>: it is a private
          // file streamed by the app, not something Next can optimise.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={index}
            className={styles.figure}
            src={questionImageUrl(questionId, part.name)}
            alt={part.alt}
            loading="lazy"
          />
        ),
      )}
    </>
  );
}
