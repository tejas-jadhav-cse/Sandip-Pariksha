import {describe, expect, it} from 'vitest';
import {redactFields, redactText} from '@/lib/logger';

describe('log redaction (Phase 2 §G4.4)', () => {
  it('drops secret-named fields at any depth', () => {
    const out = redactFields({
      user: 'u1',
      password: 'hunter2',
      nested: {sessionToken: 'abc', totpSecret: 'JBSW', answerKey: [1, 2], ok: true},
      list: [{apiKey: 'k'}],
      headers: {cookie: 'sujc_session=xyz', Authorization: 'Bearer t'},
    });
    expect(out).toEqual({
      user: 'u1',
      password: '[redacted]',
      nested: {sessionToken: '[redacted]', totpSecret: '[redacted]', answerKey: '[redacted]', ok: true},
      list: [{apiKey: '[redacted]'}],
      headers: {cookie: '[redacted]', Authorization: '[redacted]'},
    });
  });

  it('leaves ordinary fields alone', () => {
    expect(redactFields({passed: 3, bypassed: false, keyCount: 2, requestId: 'r-1'})).toEqual({
      passed: 3,
      bypassed: false,
      keyCount: 2,
      requestId: 'r-1',
    });
  });

  it('masks a roadmap ticket in a path, by reusing maskToken', () => {
    expect(redactText('GET /r/asset123/4/SECRETTICKET/index.html')).toBe(
      'GET /r/asset123/4/<token>/index.html',
    );
  });

  it('masks credentials in connection URLs and query strings', () => {
    expect(redactText('postgresql://lms:s3cret@postgres:5432/lms')).toBe(
      'postgresql://lms:[redacted]@postgres:5432/lms',
    );
    expect(redactText('/reset?token=abc123&next=/s')).toBe('/reset?token=[redacted]&next=/s');
  });

  it('turns an Error into its masked message and a Date into ISO text', () => {
    expect(redactFields({error: new Error('password=abc failed')})).toEqual({
      error: 'password=[redacted] failed',
    });
    expect(redactFields({at: new Date('2026-12-18T00:00:00Z')})).toEqual({
      at: '2026-12-18T00:00:00.000Z',
    });
  });

  it('stops at a sane depth instead of walking a huge object', () => {
    const deep = {a: {b: {c: {d: {e: 'x'}}}}};
    expect(redactFields(deep)).toEqual({a: {b: {c: {d: '[…]'}}}});
  });
});
