import {describe, expect, it, vi, beforeEach} from 'vitest';

/**
 * Who the control room says is in the room (spec §15, D-63).
 *
 * Three rules that are easy to get subtly wrong and impossible to notice
 * without a hall full of students:
 *
 *  - a heartbeat must not erase the lab and PC number a teacher needs to
 *    walk up to a stuck student;
 *  - a socket closing on the way to the result page must not turn a student
 *    who just handed their paper in red;
 *  - a student may only rejoin an exam they already have a paper on.
 */

const participantFindUnique = vi.fn();
const participantUpdate = vi.fn();
const participantUpdateMany = vi.fn();
const attemptFindFirst = vi.fn();

vi.mock('../../lib/prisma', () => ({
  prisma: {
    liveParticipant: {
      findUnique: participantFindUnique,
      update: participantUpdate,
      updateMany: participantUpdateMany,
    },
    attempt: {findFirst: attemptFindFirst},
  },
}));

vi.mock('../../lib/audit', () => ({audit: vi.fn()}));

const {markDisconnected, recordHeartbeat, rejoinExam} = await import('../../lib/live/runtime');

beforeEach(() => {
  participantFindUnique.mockReset();
  participantUpdate.mockReset().mockResolvedValue({});
  participantUpdateMany.mockReset().mockResolvedValue({count: 1});
  attemptFindFirst.mockReset();
});

describe('a heartbeat', () => {
  it('keeps the lab and PC the student typed at the lobby door', async () => {
    participantFindUnique.mockResolvedValue({
      status: 'WRITING',
      device: {ua: 'Chrome', screen: '1366x768', lab: 'Lab 2 · PC 14'},
    });

    await recordHeartbeat('exam-1', 'student-1', {answered: 7, total: 31, fullscreen: true});

    const data = participantUpdate.mock.calls[0]![0].data;
    expect(data.device).toEqual({
      ua: 'Chrome',
      screen: '1366x768',
      lab: 'Lab 2 · PC 14',
      progress: {answered: 7, total: 31, fullscreen: true},
    });
  });

  it('brings a student who dropped back to writing', async () => {
    participantFindUnique.mockResolvedValue({status: 'DISCONNECTED', device: {}});

    await recordHeartbeat('exam-1', 'student-1', {answered: 1, total: 31, fullscreen: true});

    expect(participantUpdate.mock.calls[0]![0].data.status).toBe('WRITING');
  });

  it('leaves a submitted paper alone', async () => {
    participantFindUnique.mockResolvedValue({status: 'SUBMITTED', device: {}});

    await recordHeartbeat('exam-1', 'student-1', {answered: 31, total: 31, fullscreen: true});

    expect(participantUpdate.mock.calls[0]![0].data.status).toBeUndefined();
  });

  it('does nothing for somebody who is not on this exam', async () => {
    participantFindUnique.mockResolvedValue(null);

    await recordHeartbeat('exam-1', 'stranger', {answered: 0, total: 31, fullscreen: true});

    expect(participantUpdate).not.toHaveBeenCalled();
  });
});

describe('a socket closing', () => {
  it('only drops someone who was still working', async () => {
    await markDisconnected('exam-1', 'student-1');

    const where = participantUpdateMany.mock.calls[0]![0].where;
    expect(where.status).toEqual({in: ['WRITING', 'IN_LOBBY']});
    expect(participantUpdateMany.mock.calls[0]![0].data).toEqual({status: 'DISCONNECTED'});
  });
});

describe('rejoining the exam screen', () => {
  const context = {id: 'exam-1', deadlineAt: new Date('2026-03-04T12:00:00Z')} as never;

  it('is refused without a paper in progress', async () => {
    attemptFindFirst.mockResolvedValue(null);

    expect(await rejoinExam(context, 'student-1')).toBeNull();
    expect(participantUpdateMany).not.toHaveBeenCalled();
  });

  it('asks only for a paper that is still open on this exam', async () => {
    attemptFindFirst.mockResolvedValue({id: 'attempt-1', deadlineAt: null});

    await rejoinExam(context, 'student-1');

    expect(attemptFindFirst.mock.calls[0]![0].where).toEqual({
      liveExamId: 'exam-1',
      userId: 'student-1',
      status: 'IN_PROGRESS',
    });
  });

  it('gives back the student’s own deadline when one student was extended', async () => {
    attemptFindFirst.mockResolvedValue({
      id: 'attempt-1',
      deadlineAt: new Date('2026-03-04T12:10:00Z'),
    });

    const result = await rejoinExam(context, 'student-1');

    expect(result?.deadlineAt).toBe('2026-03-04T12:10:00.000Z');
  });

  it('falls back to the exam’s deadline when they were not', async () => {
    attemptFindFirst.mockResolvedValue({id: 'attempt-1', deadlineAt: null});

    const result = await rejoinExam(context, 'student-1');

    expect(result?.deadlineAt).toBe('2026-03-04T12:00:00.000Z');
  });

  it('never revives a student the teacher removed', async () => {
    attemptFindFirst.mockResolvedValue({id: 'attempt-1', deadlineAt: null});

    await rejoinExam(context, 'student-1');

    expect(participantUpdateMany.mock.calls[0]![0].where.status).toEqual({not: 'REMOVED'});
  });
});
