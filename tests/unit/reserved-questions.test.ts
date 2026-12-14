import {describe, expect, it, vi, beforeEach} from 'vitest';

/**
 * A question held back for a live exam never reaches a practice paper (D-62).
 *
 * The rule lives in ONE place — `loadBank`'s `status: PUBLISHED` filter — and
 * every generator is downstream of it, which is exactly why it is worth a
 * test: the day somebody adds a seventh generator that queries `question`
 * directly, this is what notices.
 */

const findMany = vi.fn();
const groupBy = vi.fn();

vi.mock('../../lib/prisma', () => ({
  prisma: {
    question: {findMany},
    response: {groupBy},
    // Answers packed into finished attempts (v2 §7) count as seen as well.
    attempt: {findMany: vi.fn().mockResolvedValue([])},
  },
}));

const {loadBank} = await import('../../lib/attempts/context');

const context = {
  userId: 'student-1',
  streamId: 'stream-sci',
  streamCode: 'SCI',
  streamName: 'Science',
  subjectId: 'subject-it',
  subjectName: 'Information Technology',
  versionId: 'version-2026',
  standardIsLive: true,
  blueprint: {durationMin: 150, totalMarks: 80, sections: [], matrix: {}, optionalMatrix: {}},
  chapters: [],
};

beforeEach(() => {
  findMany.mockReset().mockResolvedValue([]);
  groupBy.mockReset().mockResolvedValue([]);
});

describe('the bank a generated paper draws from', () => {
  it('asks the database only for PUBLISHED questions', async () => {
    await loadBank(context);

    const where = findMany.mock.calls[0]?.[0]?.where;
    expect(where.status).toBe('PUBLISHED');
  });

  it('therefore cannot return a RESERVED one', async () => {
    // The filter is the rule. If this ever becomes `status: {not: ARCHIVED}`
    // or similar, a question held for Friday's live exam turns up in a mock
    // on Tuesday and the exam is spoiled before it runs.
    await loadBank(context);

    const where = findMany.mock.calls[0]?.[0]?.where;
    expect(where.status).not.toBe('RESERVED');
    expect(where.status).not.toMatchObject({not: expect.anything()});
    expect(where.status).not.toMatchObject({in: expect.anything()});
  });

  it('keeps the filter when it is narrowed to one concept', async () => {
    await loadBank(context, {conceptIds: ['concept-1']});

    const where = findMany.mock.calls[0]?.[0]?.where;
    expect(where.status).toBe('PUBLISHED');
    expect(where.conceptId).toEqual({in: ['concept-1']});
  });

  it('keeps the filter when it is narrowed to chapters', async () => {
    await loadBank(
      {
        ...context,
        chapters: [
          {
            id: 'chapter-1',
            code: 'SCI-1',
            number: 1,
            name: 'Advanced Web Designing',
            boardMarks: 20,
          },
        ],
      },
      {chapterCodes: ['SCI-1']},
    );

    const where = findMany.mock.calls[0]?.[0]?.where;
    expect(where.status).toBe('PUBLISHED');
  });

  it('is the only place a student-facing draw reads the question table', async () => {
    // The guard that matters in a year's time. `loadBank` and the bookmark
    // list and the chapter-test pair count all read `question` directly, and
    // every one of them has to carry the PUBLISHED filter — the day a
    // seventh generator forgets, a question held for Friday's live exam
    // turns up in a mock on Tuesday.
    const {readFileSync} = await import('node:fs');

    // Only the queries that CHOOSE questions for a student. Looking up
    // questions a student already answered or bookmarked is exempt on
    // purpose: those must still render after the question is reserved or
    // archived, or a student's own review would go blank behind them.
    const chooses = [
      'lib/attempts/context.ts', // loadBank — every generator
      'lib/attempts/catalogue.ts', // the chapter test's match-pair count
    ];

    for (const file of chooses) {
      const source = readFileSync(file, 'utf8');
      const queries = source.match(/prisma\.question\.findMany\(\{[\s\S]*?\n {2}\}\)/g) ?? [];
      expect(queries.length, `${file} should query the bank`).toBeGreaterThan(0);

      for (const query of queries) {
        expect(query, `${file} must filter on PUBLISHED`).toContain('PubStatus.PUBLISHED');
      }
    }

    // And a bookmark can only be placed on a question the student may meet.
    const bookmarks = readFileSync('lib/attempts/bookmarks.ts', 'utf8');
    expect(bookmarks).toContain('status: PubStatus.PUBLISHED');
  });

  it('scopes to this student’s own subject and active version too', async () => {
    // The same query carries the other two rules that keep a Commerce
    // student out of a Science paper — and, since M10A, keep a second
    // subject in the same course out of this one's bank (D-89).
    await loadBank(context);

    const where = findMany.mock.calls[0]?.[0]?.where;
    expect(where.concept.versionId).toBe('version-2026');
    expect(where.concept.topic.chapter.subjectId).toBe('subject-it');
    expect(where.concept.topic.chapter.streamId).toBeUndefined();
  });
});
