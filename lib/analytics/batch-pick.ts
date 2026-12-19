/**
 * Which batch Batch analytics opens on when the URL names none (spec §14.3):
 * the one with the most recent scored paper, then the most scored papers,
 * then the biggest. The biggest alone opened on "XII Commerce A" with nothing
 * to show. Pure, so it is unit-tested.
 */
export interface BatchActivity {
  id: string;
  students: number;
  scored: number;
  lastScoredAt: Date | null;
}

export function defaultBatch<T extends BatchActivity>(options: readonly T[]): T | null {
  return (
    [...options].sort(
      (a, b) =>
        (b.lastScoredAt?.getTime() ?? 0) - (a.lastScoredAt?.getTime() ?? 0) ||
        b.scored - a.scored ||
        b.students - a.students,
    )[0] ?? null
  );
}
