import {describe, expect, it} from 'vitest';
import type {Response as ResponseRow} from '@prisma/client';
import {boardEstimate, percentOf, rankChapterRisk} from '@/lib/analytics/progress';
import {fromPacked, readPacked, toPacked} from '@/lib/attempts/packed';
import {monthsAgo} from '@/lib/retention';

describe('My progress arithmetic (v2 §6)', () => {
  it('scores a checked paper on its total, a pending one on Q1–Q6 only', () => {
    expect(
      percentOf({scoreAuto: 50, scoreTotal: 60, totalMarks: 80, manualPending: false, autoMarks: 60}),
    ).toEqual({percent: 75, partial: false});
    expect(
      percentOf({scoreAuto: 45, scoreTotal: null, totalMarks: 80, manualPending: true, autoMarks: 60}),
    ).toEqual({percent: 75, partial: true});
    expect(
      percentOf({scoreAuto: 0, scoreTotal: null, totalMarks: 0, manualPending: true, autoMarks: 0}),
    ).toBeNull();
  });

  it('estimates the board score from the last three full papers, min to max', () => {
    expect(boardEstimate([10, 65, 70, 72.5], 80)).toEqual({low: 52, high: 58, total: 80});
    expect(boardEstimate([65, 70], 80)).toBeNull();
  });

  it('ranks chapters by marks at risk, an untried chapter risking every mark', () => {
    const ranked = rankChapterRisk([
      {code: 'A', name: 'A', accuracy: 0.9, boardMarks: 20},
      {code: 'B', name: 'B', accuracy: 0.4, boardMarks: 10},
      {code: 'C', name: 'C', accuracy: null, boardMarks: 15},
    ]);
    expect(ranked.map((row) => row.code)).toEqual(['C', 'B', 'A']);
    expect(ranked[1]!.atRisk).toBeCloseTo(6);
  });
});

describe('packed answers (v2 §7)', () => {
  const row: ResponseRow = {
    attemptId: 'a1',
    questionId: 'q1',
    answer: [0, 3],
    markedReview: true,
    visited: true,
    isCorrect: false,
    marksAwarded: 1,
    timeSpentS: 42,
    checkedById: 'f1',
    checkedAt: new Date('2026-12-14T05:00:00Z'),
    remark: 'see marking point 2',
  };

  it('round-trips every field a reader uses', () => {
    expect(fromPacked('a1', toPacked(row))).toEqual(row);
  });

  it('leaves defaults out, so a plain answer is small', () => {
    const plain = toPacked({
      ...row,
      markedReview: false,
      checkedById: null,
      checkedAt: null,
      remark: null,
    });
    expect(Object.keys(plain).sort()).toEqual(['a', 'c', 'm', 'q', 't', 'v']);
  });

  it('treats anything but an array as not packed', () => {
    expect(readPacked(null)).toBeNull();
    expect(readPacked({})).toBeNull();
    expect(readPacked([])).toEqual([]);
  });
});

describe('retention periods (v2 §7)', () => {
  it('counts months back on the calendar', () => {
    expect(monthsAgo(12, new Date('2026-12-14T00:00:00Z')).toISOString()).toBe(
      '2025-12-14T00:00:00.000Z',
    );
    expect(monthsAgo(24, new Date('2026-12-14T00:00:00Z')).getUTCFullYear()).toBe(2024);
  });
});
