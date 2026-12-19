import {describe, expect, it} from 'vitest';
import {liveAttendance} from '../../lib/analytics/live-attendance';

const exam = (id: string, startedAt: string | null, paperId = 'paper-1', title = id) => ({
  id,
  title,
  code: id.toUpperCase(),
  state: 'ENDED',
  scheduledAt: new Date('2026-12-01T04:30:00Z'),
  startedAt: startedAt ? new Date(startedAt) : null,
  paperId,
});

const items = [
  {paperId: 'paper-1', type: 'FIB', marks: 1},
  {paperId: 'paper-1', type: 'MCQ2', marks: 2},
  {paperId: 'paper-1', type: 'MATCH', marks: 1},
  // Q7 and Q8 wait for a teacher, so they are not part of Q1–Q6.
  {paperId: 'paper-1', type: 'SHORT', marks: 2},
  {paperId: 'paper-1', type: 'CODE', marks: 5},
];

describe('liveAttendance', () => {
  const members = ['a', 'b', 'c', 'd'];

  it('counts present, absent and the Q1–Q6 average for the batch', () => {
    const [row] = liveAttendance({
      exams: [exam('x1', '2026-12-10T05:00:00Z')],
      memberIds: members,
      participants: [
        {liveExamId: 'x1', userId: 'a'},
        {liveExamId: 'x1', userId: 'b'},
        {liveExamId: 'x1', userId: 'c'},
        // Someone from another batch in the same exam is not this batch's.
        {liveExamId: 'x1', userId: 'outsider'},
      ],
      attempts: [
        {liveExamId: 'x1', userId: 'a', status: 'SUBMITTED', scoreAuto: 3},
        {liveExamId: 'x1', userId: 'b', status: 'SUBMITTED', scoreAuto: 4},
        // Still writing: present, but no score to average yet.
        {liveExamId: 'x1', userId: 'c', status: 'IN_PROGRESS', scoreAuto: null},
        {liveExamId: 'x1', userId: 'outsider', status: 'SUBMITTED', scoreAuto: 0},
      ],
      items,
    });

    expect(row).toMatchObject({
      allowed: 4,
      present: 3,
      absent: 1,
      scored: 2,
      averageAuto: 3.5,
      autoMarks: 4,
      href: '/f/live/x1#results',
    });
  });

  it("follows the control room's rule: in the lobby and with a paper", () => {
    const [row] = liveAttendance({
      exams: [exam('x1', '2026-12-10T05:00:00Z')],
      memberIds: members,
      // b came to the lobby but has no paper; c has a paper but no lobby row.
      participants: [
        {liveExamId: 'x1', userId: 'a'},
        {liveExamId: 'x1', userId: 'b'},
      ],
      attempts: [
        {liveExamId: 'x1', userId: 'a', status: 'SUBMITTED', scoreAuto: 2},
        {liveExamId: 'x1', userId: 'c', status: 'SUBMITTED', scoreAuto: 4},
      ],
      items,
    });
    expect(row).toMatchObject({present: 1, absent: 3, averageAuto: 2});
  });

  it('counts a student once even with two papers for one exam', () => {
    const [row] = liveAttendance({
      exams: [exam('x1', '2026-12-10T05:00:00Z')],
      memberIds: members,
      participants: [{liveExamId: 'x1', userId: 'a'}],
      attempts: [
        {liveExamId: 'x1', userId: 'a', status: 'SUBMITTED', scoreAuto: 4},
        {liveExamId: 'x1', userId: 'a', status: 'IN_PROGRESS', scoreAuto: null},
      ],
      items,
    });
    expect(row).toMatchObject({present: 1, absent: 3, scored: 1, averageAuto: 4});
  });

  it('has no average before anybody is scored', () => {
    const [row] = liveAttendance({
      exams: [exam('x1', '2026-12-10T05:00:00Z', 'paper-2')],
      memberIds: members,
      participants: [],
      attempts: [],
      items,
    });
    expect(row).toMatchObject({present: 0, absent: 4, averageAuto: null, autoMarks: 0});
  });

  it('lists the most recent first and stops at the limit', () => {
    const rows = liveAttendance({
      exams: [
        exam('old', '2026-11-01T05:00:00Z'),
        exam('new', '2026-12-15T05:00:00Z'),
        // Not started: placed by its scheduled time (1 Dec).
        exam('planned', null),
        exam('mid', '2026-12-05T05:00:00Z'),
      ],
      memberIds: members,
      participants: [],
      attempts: [],
      items: [],
      limit: 3,
    });
    expect(rows.map((row) => row.id)).toEqual(['new', 'mid', 'planned']);
  });
});
