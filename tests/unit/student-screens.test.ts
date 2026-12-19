import {describe, expect, it} from 'vitest';
import {LiveState, PaperKind} from '@prisma/client';
import {fullPaperEstimate} from '@/lib/analytics/progress';
import {kindShown, pageFrom, toResult} from '@/lib/analytics/results';
import {liveCard} from '@/lib/analytics/home';
import {dateTicks, xAt, yAt} from '@/lib/analytics/trend-axis';

/**
 * The student screens' small rules (UI review): the board estimate's basis,
 * the results list, the live-exam card on Home and the trend chart's axis.
 */

const paper = (
  kind: string,
  scoreTotal: number | null,
  manualPending = scoreTotal === null,
  totalMarks = 80,
) => ({kind, totalMarks, scoreTotal, manualPending});

describe('estimated board score', () => {
  it('uses only fully checked full papers, the same basis as Home’s mock average', () => {
    // Home said "13 / 80" while My progress said "0 / 80": the newer papers
    // were unchecked and counted on Q1–Q6 alone.
    const rows = [
      paper('FULL_MOCK', 13),
      paper('FULL_MOCK', 13),
      paper('FULL_MOCK', 13),
      paper('FULL_MOCK', null),
      paper('FULL_MOCK', null),
    ];
    expect(fullPaperEstimate(rows, 80)).toEqual({
      estimate: {low: 13, high: 13, total: 80, waiting: 2},
      waiting: 2,
    });
  });

  it('takes the last three checked papers, min to max, and ignores custom mocks', () => {
    const rows = [
      paper('FULL_MOCK', 20),
      paper('MODEL', 52),
      paper('CUSTOM', 30, false, 35),
      paper('PYQ', 58),
      paper('SERIES', 56),
    ];
    expect(fullPaperEstimate(rows, 80).estimate).toEqual({
      low: 52,
      high: 58,
      total: 80,
      waiting: 0,
    });
  });

  it('shows none with fewer than three checked, and says how many wait', () => {
    const rows = [paper('FULL_MOCK', 40), paper('FULL_MOCK', null), paper('PYQ', null)];
    expect(fullPaperEstimate(rows, 80)).toEqual({estimate: null, waiting: 2});
    expect(fullPaperEstimate([], 80)).toEqual({estimate: null, waiting: 0});
  });
});

describe('results list', () => {
  const base = {
    id: 'a1',
    at: new Date('2026-12-18T10:00:00Z'),
    title: 'Mock test · Science',
    kind: PaperKind.FULL_MOCK,
    totalMarks: 80,
  };

  it('shows Q1–Q6 so far while Q7/Q8 wait, the total once checked', () => {
    expect(toResult({...base, scoreAuto: 31, scoreTotal: null, manualPending: true})).toMatchObject(
      {
        score: 31,
        pending: true,
      },
    );
    expect(toResult({...base, scoreAuto: 31, scoreTotal: 44, manualPending: false})).toMatchObject({
      score: 44,
      pending: false,
    });
  });

  it('names the kind only where the title does not already', () => {
    expect(kindShown(PaperKind.FULL_MOCK)).toBeNull();
    expect(kindShown(PaperKind.CUSTOM)).toBeNull();
    expect(kindShown(PaperKind.LIVE)).toBe(PaperKind.LIVE);
    expect(kindShown(PaperKind.PYQ)).toBe(PaperKind.PYQ);
  });

  it('reads a page number, falling back to the first', () => {
    expect(pageFrom('2', 25)).toBe(2);
    expect(pageFrom('4', 25)).toBe(1);
    expect(pageFrom('0', 25)).toBe(1);
    expect(pageFrom('x', 25)).toBe(1);
    expect(pageFrom(undefined, 0)).toBe(1);
  });
});

describe('the live-exam card on Home', () => {
  const exam = (state: LiveState, participants: {status: string}[] = []) =>
    liveCard({
      code: 'abc-defg-hij',
      title: 'Unit test',
      scheduledAt: new Date(),
      state,
      paper: {totalMarks: 80, durationMin: 150},
      participants,
    });

  it('lets a student in before the start, as /s/live does', () => {
    expect(exam(LiveState.SCHEDULED)).toMatchObject({state: 'upcoming', canEnter: true});
    expect(exam(LiveState.LOBBY)).toMatchObject({state: 'lobby', canEnter: true});
  });

  it('after the start, only back to a paper they are writing', () => {
    expect(exam(LiveState.LIVE)).toMatchObject({state: 'live', canEnter: false});
    expect(exam(LiveState.LIVE, [{status: 'WRITING'}])).toMatchObject({canEnter: true});
    expect(exam(LiveState.PAUSED, [{status: 'DISCONNECTED'}])).toMatchObject({
      state: 'live',
      canEnter: true,
    });
    expect(exam(LiveState.LIVE, [{status: 'SUBMITTED'}])).toMatchObject({canEnter: false});
  });
});

describe('score trend axis', () => {
  it('spreads points across the plot, a single one in the middle', () => {
    expect(xAt(0, 1)).toBe(50);
    expect(xAt(0, 5)).toBe(3);
    expect(xAt(4, 5)).toBe(97);
    expect(yAt(100)).toBe(0);
    expect(yAt(0)).toBe(100);
    expect(yAt(130)).toBe(0);
  });

  it('always dates the first and last paper, the rest as minor ticks', () => {
    expect(dateTicks(0)).toEqual([]);
    expect(dateTicks(1)).toEqual([{index: 0, minor: false}]);
    expect(dateTicks(2)).toEqual([
      {index: 0, minor: false},
      {index: 1, minor: false},
    ]);
    const ticks = dateTicks(20);
    expect(ticks).toHaveLength(6);
    expect(ticks[0]).toEqual({index: 0, minor: false});
    expect(ticks.at(-1)).toEqual({index: 19, minor: false});
    expect(ticks.slice(1, -1).every((tick) => tick.minor)).toBe(true);
  });
});
