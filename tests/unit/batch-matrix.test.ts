import {describe, expect, it} from 'vitest';
import {
  buildChapterMatrix,
  heatStep,
  percentOf,
  sortMatrixRows,
} from '../../lib/analytics/batch-matrix';

const chapters = [
  // Out of order on purpose: columns follow the chapter number.
  {id: 'c3', code: 'SCI-3', number: 3, name: 'Advanced JavaScript', conceptIds: ['k31', 'k32']},
  {id: 'c1', code: 'SCI-1', number: 1, name: 'Advanced Web Designing', conceptIds: ['k11']},
];

const students = [
  {userId: 'u-aarav', prn: '2026SUJC01234', fullName: 'Aarav Patil'},
  {userId: 'u-isha', prn: '2026SUJC01235', fullName: 'isha Kulkarni'},
  {userId: 'u-neha', prn: '2026SUJC01236', fullName: 'Neha Joshi'},
];

const stat = (userId: string, conceptId: string, attempts: number, correct: number) => ({
  userId,
  conceptId,
  attempts,
  correct,
});

describe('buildChapterMatrix', () => {
  const matrix = buildChapterMatrix({
    chapters,
    students,
    stats: [
      // Aarav: chapter 3 pooled across two concepts, 31 of 74.
      stat('u-aarav', 'k31', 70, 30),
      stat('u-aarav', 'k32', 4, 1),
      stat('u-aarav', 'k11', 10, 0),
      // Isha: chapter 1 only.
      stat('u-isha', 'k11', 4, 3),
      // A roll-up with no answers counts as not tried, as on the profile.
      stat('u-isha', 'k31', 0, 0),
      // A concept outside the course counts nowhere.
      stat('u-isha', 'other-stream', 50, 50),
      // Neha has answered nothing.
    ],
  });

  it('orders columns by chapter number', () => {
    expect(matrix.chapters.map((chapter) => chapter.code)).toEqual(['SCI-1', 'SCI-3']);
  });

  it("pools a chapter's concepts by answers, as the student profile does", () => {
    const aarav = matrix.rows.find((row) => row.userId === 'u-aarav')!;
    // Not the mean of 30/70 and 1/4 (0.339): every answer counts once.
    expect(aarav.cells[1]).toEqual({accuracy: 31 / 74, correct: 31, attempts: 74});
    expect(percentOf(aarav.cells[1]!.accuracy!)).toBe(42);
  });

  it('keeps not tried apart from 0%', () => {
    const aarav = matrix.rows.find((row) => row.userId === 'u-aarav')!;
    const isha = matrix.rows.find((row) => row.userId === 'u-isha')!;
    const neha = matrix.rows.find((row) => row.userId === 'u-neha')!;

    expect(aarav.cells[0]).toEqual({accuracy: 0, correct: 0, attempts: 10});
    expect(isha.cells[1]).toEqual({accuracy: null, correct: 0, attempts: 0});
    expect(neha.overall.accuracy).toBeNull();
    expect(heatStep(aarav.cells[0]!.accuracy)).toBe(0);
    expect(heatStep(isha.cells[1]!.accuracy)).toBe('none');
  });

  it('pools the overall across chapters and ignores concepts outside the course', () => {
    const aarav = matrix.rows.find((row) => row.userId === 'u-aarav')!;
    const isha = matrix.rows.find((row) => row.userId === 'u-isha')!;
    expect(aarav.overall).toEqual({accuracy: 31 / 84, correct: 31, attempts: 84});
    expect(isha.overall).toEqual({accuracy: 3 / 4, correct: 3, attempts: 4});
  });

  it('averages each column over the students who tried it, each once', () => {
    // Chapter 1: Aarav 0%, Isha 75%; Neha left out rather than counted as 0.
    expect(matrix.averages[0]).toEqual({accuracy: 0.375, tried: 2});
    // Chapter 3: Aarav only.
    expect(matrix.averages[1]).toEqual({accuracy: 31 / 74, tried: 1});
    expect(matrix.overallAverage.tried).toBe(2);
    expect(matrix.overallAverage.accuracy).toBeCloseTo((31 / 84 + 3 / 4) / 2);
    expect(matrix.anyTried).toBe(true);
  });

  it('says so when nobody has answered anything', () => {
    const empty = buildChapterMatrix({chapters, students, stats: []});
    expect(empty.anyTried).toBe(false);
    expect(empty.averages).toEqual([
      {accuracy: null, tried: 0},
      {accuracy: null, tried: 0},
    ]);
    expect(empty.rows).toHaveLength(3);
  });
});

describe('sortMatrixRows', () => {
  const row = (fullName: string, prn: string, accuracy: number | null) => ({
    fullName,
    prn,
    overall: {accuracy, correct: 0, attempts: accuracy === null ? 0 : 1},
  });
  const rows = [
    row('Neha Joshi', '3', 0.4),
    row('aarav Patil', '1', null),
    row('Isha Kulkarni', '2', 0.9),
    row('Om Shinde', '4', 0.4),
  ];

  it('sorts by name without regard to case', () => {
    expect(sortMatrixRows(rows, 'name', 'ascending').map((r) => r.prn)).toEqual([
      '1',
      '2',
      '3',
      '4',
    ]);
    expect(sortMatrixRows(rows, 'name', 'descending').map((r) => r.prn)).toEqual([
      '4',
      '3',
      '2',
      '1',
    ]);
  });

  it('sorts by overall accuracy with not tried last either way, ties by name', () => {
    expect(sortMatrixRows(rows, 'overall', 'ascending').map((r) => r.prn)).toEqual([
      '3',
      '4',
      '2',
      '1',
    ]);
    expect(sortMatrixRows(rows, 'overall', 'descending').map((r) => r.prn)).toEqual([
      '2',
      '3',
      '4',
      '1',
    ]);
  });

  it('leaves its input alone', () => {
    const before = rows.map((r) => r.prn);
    sortMatrixRows(rows, 'overall', 'ascending');
    expect(rows.map((r) => r.prn)).toEqual(before);
  });
});

describe('heatStep', () => {
  it('reads the rounded percentage, so a cell labelled 80% is drawn as 80%', () => {
    expect(heatStep(null)).toBe('none');
    expect(heatStep(0)).toBe(0);
    expect(heatStep(0.19)).toBe(0);
    expect(heatStep(0.2)).toBe(1);
    expect(heatStep(0.594)).toBe(2);
    expect(heatStep(0.596)).toBe(3);
    expect(heatStep(0.7951)).toBe(4);
    expect(heatStep(1)).toBe(4);
  });
});
