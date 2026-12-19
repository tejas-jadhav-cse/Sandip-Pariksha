import {describe, expect, it} from 'vitest';
import {isAnswered} from '@/lib/practice/draft';
import {MAX_AGE_MS, parseSession, sessionKey, type SavedSession} from '@/lib/practice/resume';

const saved = (over: Partial<SavedSession> = {}): SavedSession => ({
  v: 1,
  questions: [
    {
      questionId: 'q1',
      section: 'Q2',
      number: 1,
      type: 'TF',
      body: 'HTML is a markup language.',
      marks: 1,
      codeLanguage: null,
      orGroup: null,
      options: null,
      result: null,
    },
  ],
  keys: [],
  seed: 7,
  rules: {} as SavedSession['rules'],
  drafts: {},
  index: 0,
  skipped: [],
  results: [],
  sent: [],
  clientId: 'c1',
  startedAt: new Date('2026-12-19T04:00:00Z').toISOString(),
  ...over,
});

describe('a practice answer ready to check', () => {
  it('needs something typed, chosen or picked', () => {
    expect(isAnswered({kind: 'text', value: '  '})).toBe(false);
    expect(isAnswered({kind: 'text', value: '<form>'})).toBe(true);
    expect(isAnswered({kind: 'bool', value: null})).toBe(false);
    expect(isAnswered({kind: 'bool', value: false})).toBe(true);
    expect(isAnswered({kind: 'choice', indexes: []})).toBe(false);
    expect(isAnswered({kind: 'choice', indexes: [2]})).toBe(true);
    expect(isAnswered({kind: 'none'})).toBe(false);
  });

  it('needs every item of a match matched', () => {
    expect(isAnswered({kind: 'match', picks: {a: 0, b: null, c: null, d: null}})).toBe(false);
    expect(isAnswered({kind: 'match', picks: {a: 0, b: 2, c: 1, d: 4}})).toBe(true);
    expect(isAnswered({kind: 'match', picks: {}})).toBe(false);
  });
});

describe('a practice session kept for a refresh', () => {
  const now = Date.parse('2026-12-19T05:00:00Z');

  it('is keyed by student and address', () => {
    expect(sessionKey('u1', 'chapter=SCI-3&count=10')).toBe(
      'lms.practice.v1.u1.chapter=SCI-3&count=10',
    );
  });

  it('comes back whole, its place kept inside the batch', () => {
    const back = parseSession(JSON.stringify(saved({index: 4})), now);
    expect(back?.clientId).toBe('c1');
    expect(back?.index).toBe(0);
  });

  it('is dropped when missing, broken, of another shape or too old', () => {
    expect(parseSession(null, now)).toBeNull();
    expect(parseSession('{not json', now)).toBeNull();
    expect(parseSession(JSON.stringify({...saved(), v: 2}), now)).toBeNull();
    expect(parseSession(JSON.stringify(saved({questions: []})), now)).toBeNull();
    const stale = new Date(now - MAX_AGE_MS - 1).toISOString();
    expect(parseSession(JSON.stringify(saved({startedAt: stale})), now)).toBeNull();
  });
});
