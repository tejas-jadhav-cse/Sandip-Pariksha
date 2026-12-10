import {describe, expect, it, vi, beforeEach} from 'vitest';

/**
 * The worker heartbeat (spec §16, D-56).
 *
 * The question this answers is "has anything written the key recently?", and
 * the only behaviour worth pinning is what happens when the answer is no —
 * including when Redis itself is the thing that is down, because for the
 * people being told, those mean the same thing.
 */

const get = vi.fn();
const set = vi.fn();

vi.mock('../../lib/redis', () => ({
  getRedis: () => ({get, set}),
}));

vi.mock('../../lib/logger', () => ({
  logger: {warn: vi.fn(), info: vi.fn(), error: vi.fn()},
}));

const {HEARTBEAT_TTL_S, readWorkerStatus, writeHeartbeat} = await import('../../lib/worker-health');

beforeEach(() => {
  get.mockReset();
  set.mockReset();
});

describe('writing the heartbeat', () => {
  it('sets a key that expires, so silence is the signal', () => {
    void writeHeartbeat({at: '2026-12-10T10:00:00.000Z', pid: 42, queues: ['import']});

    expect(set).toHaveBeenCalledWith(
      'worker:heartbeat',
      expect.stringContaining('"pid":42'),
      'EX',
      HEARTBEAT_TTL_S,
    );
  });

  it('does not throw when Redis refuses it', async () => {
    set.mockRejectedValueOnce(new Error('down'));
    // A worker that cannot write its beat still processes jobs.
    await expect(
      writeHeartbeat({at: new Date().toISOString(), pid: 1, queues: []}),
    ).resolves.toBeUndefined();
  });
});

describe('reading the heartbeat', () => {
  it('reports a live worker with the age of its last beat', async () => {
    const at = new Date(Date.now() - 20_000).toISOString();
    get.mockResolvedValueOnce(JSON.stringify({at, pid: 7, queues: []}));

    const status = await readWorkerStatus();

    expect(status.alive).toBe(true);
    expect(status.lastSeenAt).toBe(at);
    expect(status.ageSeconds).toBeGreaterThanOrEqual(19);
  });

  it('reports a missing key as a stopped worker', async () => {
    get.mockResolvedValueOnce(null);
    expect(await readWorkerStatus()).toEqual({alive: false, lastSeenAt: null, ageSeconds: null});
  });

  it('reports Redis being down the same way', async () => {
    // For the faculty member reading the banner these mean the same thing:
    // the background jobs are not running.
    get.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    expect(await readWorkerStatus()).toEqual({alive: false, lastSeenAt: null, ageSeconds: null});
  });

  it('reports unreadable contents as a stopped worker rather than crashing', async () => {
    get.mockResolvedValueOnce('not json');
    expect((await readWorkerStatus()).alive).toBe(false);
  });
});
