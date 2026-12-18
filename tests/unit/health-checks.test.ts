import {describe, expect, it} from 'vitest';
import {
  diskCheck,
  diskFromStats,
  healthHttpStatus,
  isStrict,
  levelFor,
  memoryUsage,
  overallStatus,
  timed,
  worse,
} from '@/lib/health/checks';
import {resourcesStale, type ResourceSnapshot} from '@/lib/health/resources';

describe('thresholds (Phase 2 §G4.3)', () => {
  it('warns at 75 % disk and is critical at 90 %', () => {
    expect(levelFor(74.9, 75, 90)).toBe('ok');
    expect(levelFor(75, 75, 90)).toBe('warn');
    expect(levelFor(89.9, 75, 90)).toBe('warn');
    expect(levelFor(90, 75, 90)).toBe('critical');
  });

  it('takes the worse of two levels', () => {
    expect(worse('ok', 'warn')).toBe('warn');
    expect(worse('critical', 'warn')).toBe('critical');
    expect(worse('ok', 'ok')).toBe('ok');
  });
});

describe('disk arithmetic', () => {
  it("uses df's formula: used / (used + available to users)", () => {
    // 100 blocks, 30 free, of which 20 are available to ordinary users.
    const disk = diskFromStats('/', {blocks: 100, bfree: 30, bavail: 20, bsize: 4096});
    expect(disk.usedPercent).toBe(77.8); // 70 / 90
    expect(disk.level).toBe('warn');
    expect(disk.totalBytes).toBe(409_600);
    expect(disk.freeBytes).toBe(81_920);
  });

  it('reports an empty filesystem as 0 % rather than dividing by zero', () => {
    expect(diskFromStats('/', {blocks: 0, bfree: 0, bavail: 0, bsize: 4096}).usedPercent).toBe(0);
  });

  it('makes a full disk a critical check and a filling one a warning', () => {
    const full = diskFromStats('/', {blocks: 100, bfree: 5, bavail: 5, bsize: 1});
    expect(diskCheck(full)).toMatchObject({ok: false, severity: 'critical', freePercent: 5});
    const filling = diskFromStats('/', {blocks: 100, bfree: 20, bavail: 20, bsize: 1});
    expect(diskCheck(filling)).toMatchObject({ok: false, severity: 'warning', level: 'warn'});
    const fine = diskFromStats('/', {blocks: 100, bfree: 60, bavail: 60, bsize: 1});
    expect(diskCheck(fine)).toMatchObject({ok: true, level: 'ok'});
  });

  it('an unmeasurable disk is a warning, not an outage', () => {
    expect(diskCheck(null)).toMatchObject({ok: false, severity: 'warning'});
  });
});

describe('memory', () => {
  it('counts available memory as free', () => {
    const memory = memoryUsage(16 * 2 ** 30, 2 * 2 ** 30);
    expect(memory.usedPercent).toBe(87.5);
    expect(memory.level).toBe('warn');
    expect(memoryUsage(100, 4).level).toBe('critical');
  });
});

describe('overall status', () => {
  it('is down when a critical dependency fails', () => {
    expect(
      overallStatus({
        database: {ok: false, severity: 'critical'},
        worker: {ok: true, severity: 'warning'},
      }),
    ).toBe('down');
  });

  it('only warns when a warning-level check fails', () => {
    expect(
      overallStatus({
        database: {ok: true, severity: 'critical'},
        backup: {ok: false, severity: 'warning'},
      }),
    ).toBe('warn');
  });

  it('is ok when everything is', () => {
    expect(overallStatus({database: {ok: true, severity: 'critical'}})).toBe('ok');
  });

  it('answers 503 only to a strict caller, and only when down', () => {
    expect(healthHttpStatus({status: 'down'}, false)).toBe(200);
    expect(healthHttpStatus({status: 'down'}, true)).toBe(503);
    expect(healthHttpStatus({status: 'warn'}, true)).toBe(200);
  });

  it('reads ?strict=1 and ?strict=true', () => {
    expect(isStrict('/health?strict=1')).toBe(true);
    expect(isStrict('http://x/api/health?a=b&strict=true')).toBe(true);
    expect(isStrict('/health')).toBe(false);
    expect(isStrict('/health?strict=0')).toBe(false);
  });
});

describe('timed probes', () => {
  it('reports success and how long it took', async () => {
    const check = await timed(async () => true);
    expect(check.ok).toBe(true);
    expect(check.ms).toBeGreaterThanOrEqual(0);
  });

  it('treats a throw as a failure', async () => {
    expect((await timed(() => Promise.reject(new Error('no')))).ok).toBe(false);
  });

  it('gives up on a probe that hangs', async () => {
    const check = await timed(() => new Promise<boolean>(() => undefined), 'critical', 30);
    expect(check.ok).toBe(false);
  });
});

describe('the resource watch going quiet', () => {
  const at = (minutesAgo: number) =>
    ({at: new Date(Date.now() - minutesAgo * 60_000).toISOString()}) as ResourceSnapshot;

  it('is fresh for one missed run and stale after 35 minutes', () => {
    expect(resourcesStale(at(20))).toBe(false);
    expect(resourcesStale(at(36))).toBe(true);
    expect(resourcesStale(null)).toBe(true);
  });
});
