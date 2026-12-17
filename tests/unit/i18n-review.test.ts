import {describe, expect, it} from 'vitest';
import {
  applyReview,
  buildReviewCsv,
  parseReviewCsv,
  placeholderNames,
  type MessageTree,
} from '../../lib/i18n/review';

const en: MessageTree = {
  common: {signIn: 'Sign in', greeting: 'Hello, {name}'},
  exam: {left: '{count, plural, one {# question} other {# questions}} left'},
};
const mr: MessageTree = {
  common: {signIn: 'साइन इन', greeting: 'नमस्कार, {name}'},
  exam: {left: '{count, plural, one {# प्रश्न} other {# प्रश्न}} बाकी'},
};

function sheetWith(corrections: Record<string, string>, base: MessageTree = mr): string {
  const {rows} = parseReviewCsv(buildReviewCsv(en, base));
  const header = 'key,en,mr,mr (corrected),note';
  const lines = rows.map((r) =>
    [r.key, r.en, r.mr, corrections[r.key] ?? '', '']
      .map((v) => `"${v.replace(/"/g, '""')}"`)
      .join(','),
  );
  return [header, ...lines].join('\n');
}

describe('Marathi review sheet', () => {
  it('round-trips every key, with Devanagari and commas intact', () => {
    const csv = buildReviewCsv(en, mr);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const {rows, errors} = parseReviewCsv(csv);
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.key)).toEqual(['common.signIn', 'common.greeting', 'exam.left']);
    expect(rows[2]!.mr).toBe('{count, plural, one {# प्रश्न} other {# प्रश्न}} बाकी');
  });

  it('reads plural arguments as placeholders', () => {
    expect(placeholderNames('{count, plural, one {#} other {#}} of {total}')).toEqual([
      'count',
      'total',
    ]);
  });

  it('applies a correction and leaves blank rows alone', () => {
    const {rows} = parseReviewCsv(sheetWith({'common.signIn': 'प्रवेश करा'}));
    const {mr: next, outcomes} = applyReview(en, mr, rows);
    expect((next.common as MessageTree).signIn).toBe('प्रवेश करा');
    expect((next.common as MessageTree).greeting).toBe('नमस्कार, {name}');
    expect(outcomes).toEqual([
      {key: 'common.signIn', kind: 'applied', from: 'साइन इन', to: 'प्रवेश करा'},
    ]);
    // The input is not mutated.
    expect((mr.common as MessageTree).signIn).toBe('साइन इन');
  });

  it('refuses a correction that drops a placeholder', () => {
    const {rows} = parseReviewCsv(sheetWith({'common.greeting': 'नमस्कार'}));
    const {outcomes} = applyReview(en, mr, rows);
    expect(outcomes[0]).toMatchObject({kind: 'skipped', key: 'common.greeting'});
  });

  it('refuses a stale sheet unless forced', () => {
    const old: MessageTree = {...mr, common: {...(mr.common as MessageTree), signIn: 'जुने'}};
    const {rows} = parseReviewCsv(sheetWith({'common.signIn': 'प्रवेश करा'}, old));
    expect(applyReview(en, mr, rows).outcomes[0]).toMatchObject({kind: 'skipped'});
    expect(applyReview(en, mr, rows, {force: true}).outcomes[0]).toMatchObject({kind: 'applied'});
  });

  it('reports an unknown key and a missing column', () => {
    const {rows} = parseReviewCsv('key,en,mr,mr (corrected)\nnope.key,x,y,z\n');
    expect(applyReview(en, mr, rows).outcomes[0]).toMatchObject({kind: 'skipped'});
    expect(parseReviewCsv('key,en\na,b\n').errors.length).toBeGreaterThan(0);
  });
});
