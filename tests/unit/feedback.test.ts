import {describe, expect, it} from 'vitest';
import {type FeedbackRow, cleanPage, csvCell, feedbackCsv, feedbackInput} from '../../lib/feedback';

/** Pilot feedback (Phase 2 §G7, D-140): what is accepted and what the CSV says. */

describe('a feedback answer', () => {
  it('needs a whole rating from 1 to 5', () => {
    expect(feedbackInput.safeParse({rating: 3, confusing: '', improve: ''}).success).toBe(true);
    for (const rating of [0, 6, 2.5]) {
      expect(feedbackInput.safeParse({rating, confusing: '', improve: ''}).success).toBe(false);
    }
  });

  it('caps the two text answers', () => {
    expect(feedbackInput.safeParse({rating: 4, confusing: 'x'.repeat(2001), improve: ''}).success).toBe(false);
  });

  it('keeps only the page path, never a query or another host', () => {
    expect(cleanPage('/s/practice/session?chapter=SCI-3')).toBe('/s/practice/session');
    expect(cleanPage('/f/roadmaps/abc#top')).toBe('/f/roadmaps/abc');
    expect(cleanPage('https://evil.example/x')).toBeNull();
    expect(cleanPage('javascript:alert(1)')).toBeNull();
    expect(cleanPage(undefined)).toBeNull();
  });
});

describe('the CSV', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(4)).toBe('4');
  });

  it('defuses anything a spreadsheet would run as a formula', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@sum')).toBe("'@sum");
  });

  it('has a header, one line per answer, and a BOM so Excel reads Marathi', () => {
    const row: FeedbackRow = {
      id: 'f1',
      at: new Date('2026-12-18T05:00:00Z'),
      role: 'STUDENT',
      who: 'Aarav Patil',
      loginId: '2026SUJC01234',
      batches: 'XII Science A',
      rating: 4,
      confusing: 'कुठे क्लिक करायचे ते कळले नाही',
      improve: 'Bigger buttons, please',
      page: '/s/practice',
    };
    const csv = feedbackCsv([row]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('Sent at,Role,Name,Login ID,Batches,Rating,What was confusing,What to improve,Page');
    expect(lines[1]).toBe(
      '2026-12-18T05:00:00.000Z,Student,Aarav Patil,2026SUJC01234,XII Science A,4,कुठे क्लिक करायचे ते कळले नाही,"Bigger buttons, please",/s/practice',
    );
  });
});
