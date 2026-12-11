import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {extractComplete} from '../../lib/roadmaps/extract-complete';
import {extractChapter} from '../../lib/roadmaps/extract-chapter';
import {keyChapter, keyComplete, overlap, slug} from '../../lib/roadmaps/keys';
import type {PosterSnapshot} from '../../lib/roadmaps/types';

/**
 * Stable progress keys (R-4) and how well the two posters line up (§6).
 *
 * Progress is keyed by a slug path rather than a row id so a tick survives
 * the poster being re-uploaded and re-extracted. The same scheme is used for
 * both kinds, which is what makes ticking a topic on the chapter poster tick
 * it on the complete map: the same topic produces the same path.
 */

function load(name: string): PosterSnapshot {
  return JSON.parse(
    readFileSync(`fixtures/roadmaps/snapshots/${name}.json`, 'utf8'),
  ) as PosterSnapshot;
}

const complete = extractComplete(load('complete'));
const chapter = extractChapter(load('ch1'));
const completeKeys = keyComplete(complete, 'SCI');
const chapterKeys = keyChapter(chapter, 'SCI', 1);

describe('slugs', () => {
  it('folds a label to something a URL can carry', () => {
    expect(slug('1.2 Forms in HTML5')).toBe('1-2-forms-in-html5');
    expect(slug('datetime-local')).toBe('datetime-local');
    expect(slug('Pros & cons')).toBe('pros-and-cons');
    expect(slug('  Spaced   out  ')).toBe('spaced-out');
  });

  it('never ends on a dash, however it was cut', () => {
    const long = slug('a'.repeat(50) + ' ' + 'b'.repeat(40));
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith('-')).toBe(false);
  });
});

describe('keys on the complete poster', () => {
  it('reads as a path a person could guess', () => {
    const picker = complete.nodes.find(
      (node) => node.label === 'Picker input types' && node.level === 'GROUP',
    )!;
    expect(completeKeys.get(picker.index)).toBe('sci/ch1/1-2-forms-in-html5/picker-input-types');
  });

  it('puts a chapter’s own key at the top of its subtree', () => {
    const chapterOne = complete.nodes.find((node) => node.chapterNumber === 1)!;
    expect(completeKeys.get(chapterOne.index)).toBe('sci/ch1');
  });

  it('gives every node in the tree a key, and never the same one twice', () => {
    const keys = [...completeKeys.values()];
    expect(keys.length).toBeGreaterThan(500);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('keys on the chapter poster', () => {
  it('uses the same path for the same topic', () => {
    const picker = chapter.nodes.find((node) => node.label === 'Picker input types')!;
    expect(chapterKeys.get(picker.index)).toBe('sci/ch1/1-2-forms-in-html5/picker-input-types');
  });

  it('reaches a sub-node at the path its parents make', () => {
    const datetime = chapter.nodes.find((node) => node.label === 'datetime-local')!;
    expect(chapterKeys.get(datetime.index)).toBe(
      'sci/ch1/1-2-forms-in-html5/picker-input-types/datetime-local',
    );
  });

  it('never gives the same key twice', () => {
    const keys = [...chapterKeys.values()];
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('how well the two posters line up', () => {
  const report = overlap(completeKeys.values(), chapterKeys.values(), 'sci/ch1');

  it('matches most of chapter 1 with no fuzzy matching at all', () => {
    // Measured on the fixtures: 106 of 157 complete-map keys for chapter 1
    // land on a chapter-poster key exactly — 67.5%. The brief asks for the
    // real rate to be reported and the test to fail only below half.
    expect(report.rate).toBeGreaterThan(0.5);
    expect(report.shared.length).toBeGreaterThan(100);
  });

  it('shares the keys that matter for progress', () => {
    for (const key of [
      'sci/ch1/1-2-forms-in-html5',
      'sci/ch1/1-2-forms-in-html5/picker-input-types',
      'sci/ch1/1-2-forms-in-html5/std-xi-controls',
    ]) {
      expect(report.shared).toContain(key);
    }
  });

  it('reports the misses rather than hiding them', () => {
    // These become the fuzzy-match suggestions on the review screen; the
    // point is that they are enumerated, not that there are none.
    expect(report.completeOnly.length + report.chapterOnly.length).toBeGreaterThan(0);
    for (const key of report.completeOnly) expect(key.startsWith('sci/ch1/')).toBe(true);
  });
});
