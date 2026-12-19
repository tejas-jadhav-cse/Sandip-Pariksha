import {describe, expect, it} from 'vitest';
import {defaultBatch} from '../../lib/analytics/batch-pick';

const batch = (id: string, students: number, scored: number, last: string | null) => ({
  id,
  students,
  scored,
  lastScoredAt: last ? new Date(last) : null,
});

describe('defaultBatch', () => {
  it('opens on the batch with the newest scored paper, not the biggest', () => {
    const picked = defaultBatch([
      batch('commerce', 60, 0, null),
      batch('science', 40, 12, '2026-12-18T05:00:00Z'),
      batch('older', 55, 30, '2026-12-01T05:00:00Z'),
    ]);
    expect(picked?.id).toBe('science');
  });

  it('falls back to the most scored papers, then the biggest batch', () => {
    expect(defaultBatch([batch('a', 10, 2, null), batch('b', 5, 4, null)])?.id).toBe('b');
    expect(defaultBatch([batch('a', 10, 0, null), batch('b', 30, 0, null)])?.id).toBe('b');
  });

  it('has nothing to open without batches', () => {
    expect(defaultBatch([])).toBeNull();
  });
});
