import {describe, expect, it} from 'vitest';
import type {OutlineItem} from '../../lib/roadmaps/outline';
import {
  borrowSectionCodes,
  dropSelfNamed,
  pruneBenefitChildren,
} from '../../lib/roadmaps/outline-clean';
import {targetFromFileName} from '../../lib/roadmaps/file-names';

/**
 * Tidying the concept list (owner's review of EXTRACTED-LISTS.md).
 *
 * All three run after the extractor, never inside it: the extractor reports
 * what the poster contains and its counts are checked against the poster's
 * own header, so anything removed there would hide a real failure.
 */

let next = 0;
const node = (label: string, children: OutlineItem[] = []): OutlineItem => ({
  id: `n${next++}`,
  label,
  level: 0,
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  children,
});

const labels = (items: readonly OutlineItem[]): string[] =>
  items.flatMap((item) => [item.label, ...labels(item.children)]);

describe('pruneBenefitChildren', () => {
  it('keeps the heading and drops the argument under it', () => {
    // Chapter 4, verbatim: these are the bullet points of an argument about
    // IoT, not concepts anybody is examined on.
    const tree = [
      node('Internet of Things', [
        node('Components', [node('Sensors'), node('Actuators')]),
        node('Advantages', [node('Saves time'), node('Better data')]),
        node('Disadvantages', [node('Privacy'), node('Complexity')]),
      ]),
    ];

    expect(labels(pruneBenefitChildren(tree))).toEqual([
      'Internet of Things',
      'Components',
      'Sensors',
      'Actuators',
      'Advantages',
      'Disadvantages',
    ]);
  });

  it('matches through a section code and trailing punctuation', () => {
    const tree = [node('2.3 Pros and cons:', [node('Fewer errors'), node('High cost')])];
    expect(labels(pruneBenefitChildren(tree))).toEqual(['2.3 Pros and cons:']);
  });

  it('leaves a branch whose name merely contains one of the words', () => {
    // "Advantages of PHP over ASP" is a real topic with real children; only
    // the bare heading is an argument.
    const tree = [node('Advantages of PHP', [node('Open source'), node('Cross platform')])];
    expect(labels(pruneBenefitChildren(tree))).toHaveLength(3);
  });
});

describe('dropSelfNamed', () => {
  it('drops a child that repeats its parent', () => {
    // Posters open a branch with a definition card of the same name. On the
    // map that reads naturally; in a syllabus it is a concept whose name is
    // its own chapter.
    const tree = [
      node('Cloud computing', [node('Cloud computing'), node('Service models')]),
      node('E-commerce', [node('E-commerce'), node('Payment')]),
    ];

    expect(labels(dropSelfNamed(tree))).toEqual([
      'Cloud computing',
      'Service models',
      'E-commerce',
      'Payment',
    ]);
  });

  it('ignores case, section codes and trailing punctuation', () => {
    const tree = [node('5.4 First code', [node('first code:'), node('echo')])];
    expect(labels(dropSelfNamed(tree))).toEqual(['5.4 First code', 'echo']);
  });

  it('leaves a grandchild that happens to share a grandparent’s name', () => {
    // Only the immediate parent counts. A repeat further down is usually a
    // real cross-reference.
    const tree = [node('PHP', [node('Syntax', [node('PHP')])])];
    expect(labels(dropSelfNamed(tree))).toEqual(['PHP', 'Syntax', 'PHP']);
  });
});

describe('borrowSectionCodes', () => {
  const complete = [
    node('Advanced Web Designing', [
      node('1.1 Web designing', [node('HTML5')]),
      node('1.2 Forms in HTML5'),
    ]),
    node('Advanced JavaScript', [node('3.1 Introduction')]),
  ];

  it('numbers a chapter’s branches from the complete map', () => {
    // The numbering is the syllabus's: the complete-syllabus poster carries
    // it and the chapter posters do not.
    const chapter = [node('Web designing', [node('HTML5')]), node('Forms in HTML5')];
    expect(labels(borrowSectionCodes(chapter, complete))).toEqual([
      '1.1 Web designing',
      'HTML5',
      '1.2 Forms in HTML5',
    ]);
  });

  it('leaves a branch that already has a number alone', () => {
    const chapter = [node('1.9 Web designing')];
    expect(labels(borrowSectionCodes(chapter, complete))).toEqual(['1.9 Web designing']);
  });

  it('refuses to guess when the complete map has the name twice', () => {
    // A wrong number files a concept under the wrong section silently, which
    // is far worse than no number at all.
    const ambiguous = [node('2.1 Introduction'), node('3.1 Introduction')];
    expect(labels(borrowSectionCodes([node('Introduction')], ambiguous))).toEqual(['Introduction']);
  });

  it('does nothing when there is no complete map yet', () => {
    const chapter = [node('Web designing')];
    expect(labels(borrowSectionCodes(chapter, []))).toEqual(['Web designing']);
  });
});

describe('targetFromFileName', () => {
  it('reads the chapter a teacher’s export is named after', () => {
    for (const [name, number] of [
      ['XII-Sci-Ch3.html', 3],
      ['chapter-5.zip', 5],
      ['Ch 2 roadmap.html', 2],
      ['sci_chap_11_final.html', 11],
    ] as const) {
      expect(targetFromFileName(name), name).toEqual({chapterNumber: number});
    }
  });

  it('recognises the whole-subject map', () => {
    for (const name of ['XII-Sci-Complete-Syllabus.html', 'full map.zip', 'overview.html']) {
      expect(targetFromFileName(name), name).toEqual({complete: true});
    }
  });

  it('refuses to guess', () => {
    // A roadmap filed under the wrong chapter is worse than one not filed at
    // all: nothing says it is wrong, and a student revising chapter 3 gets
    // chapter 5. These come back for the teacher to place.
    for (const name of ['roadmap.html', 'final-v2.zip', 'Untitled.html', '2026.html']) {
      expect(targetFromFileName(name), name).toBeNull();
    }
  });
});
