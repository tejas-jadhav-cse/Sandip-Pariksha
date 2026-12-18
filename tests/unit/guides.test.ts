import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {fill, parse, parseInline, plain, publicSrc, slug, toHtml} from '../../lib/guides/markdown';

/** The guides and the privacy notice (Phase 2 §G8, D-141). */

describe('the guide Markdown', () => {
  it('reads headings, paragraphs, lists, notes, images, tables and rules', () => {
    const blocks = parse(
      [
        '<!-- a comment that is never shown -->',
        '# Title',
        '',
        'A paragraph',
        'that wraps.',
        '',
        '1. first',
        '   continued',
        '2. second',
        '',
        '- a',
        '- b',
        '',
        '> a note',
        '',
        '![Alt text](../../public/guides/faculty/01-sign-in.jpg)',
        '',
        '| Button | Use |',
        '| --- | --- |',
        '| **Start** | Begin |',
        '',
        '---',
      ].join('\n'),
    );
    expect(blocks.map((block) => block.kind)).toEqual([
      'heading', 'paragraph', 'list', 'list', 'note', 'image', 'table', 'rule',
    ]);
    expect(blocks[1]).toMatchObject({kind: 'paragraph', text: [{kind: 'text', text: 'A paragraph that wraps.'}]});
    expect(blocks[2]).toMatchObject({kind: 'list', ordered: true});
    const list = blocks[2];
    expect(list?.kind === 'list' && plain(list.items[0]!)).toBe('first continued');
    expect(blocks[6]).toMatchObject({kind: 'table', rows: [[[{kind: 'bold', text: 'Start'}], [{kind: 'text', text: 'Begin'}]]]});
  });

  it('reads bold, italic, code and links inline', () => {
    expect(parseInline('a **b** *c* `d` [e](/f)')).toEqual([
      {kind: 'text', text: 'a '},
      {kind: 'bold', text: 'b'},
      {kind: 'text', text: ' '},
      {kind: 'italic', text: 'c'},
      {kind: 'text', text: ' '},
      {kind: 'code', text: 'd'},
      {kind: 'text', text: ' '},
      {kind: 'link', text: 'e', href: '/f'},
    ]);
  });

  it('never lets HTML through', () => {
    const html = toHtml(parse('<script>alert(1)</script> **<b>x</b>**'));
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('fills values and leaves an unknown one visible', () => {
    expect(fill('{{a}} and {{b}}', {a: 12})).toBe('12 and {{b}}');
  });

  it('maps a GitHub image path to the served one', () => {
    expect(publicSrc('../../public/guides/faculty/01-sign-in.jpg')).toBe('/guides/faculty/01-sign-in.jpg');
    expect(slug('Checking Q7 and Q8')).toBe('checking-q7-and-q8');
  });
});

describe('the documents themselves', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

  for (const path of [
    'docs/guides/faculty.md',
    'docs/guides/student.en.md',
    'docs/guides/student.mr.md',
    'docs/privacy/privacy.en.md',
    'docs/privacy/privacy.mr.md',
  ]) {
    it(`${path} starts with its title`, () => {
      expect(parse(read(path))[0]).toMatchObject({kind: 'heading', level: 1});
    });
  }

  it('every screenshot the faculty guide shows exists', () => {
    for (const block of parse(read('docs/guides/faculty.md'))) {
      if (block.kind === 'image') expect(() => read(`public${publicSrc(block.src)}`)).not.toThrow();
    }
  });

  it('the privacy notice has no value left unfilled', () => {
    const values = {college: 'X', integrityMonths: 12, auditMonths: 24, sessionHours: 12, contact: 'Y'};
    for (const path of ['docs/privacy/privacy.en.md', 'docs/privacy/privacy.mr.md']) {
      expect(fill(read(path), values)).not.toMatch(/\{\{\w+\}\}/);
    }
  });

  it('the two student guides have the same sections', () => {
    const sections = (path: string) => parse(read(path)).filter((b) => b.kind === 'heading').length;
    expect(sections('docs/guides/student.mr.md')).toBe(sections('docs/guides/student.en.md'));
  });
});
