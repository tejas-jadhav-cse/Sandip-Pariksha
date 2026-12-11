import type {NodeStatus} from '@prisma/client';

/**
 * How far through a roadmap a student is (M10A §3).
 *
 * Counted over **leaves** — the things actually learnt — rather than over
 * every node, so that a chapter with four big sections and one with twelve
 * small ones are not scored as if they were the same amount of work.
 *
 * Skipped leaves leave the denominator rather than counting as failures: a
 * student who has been told to skip two topics should be able to reach 100%,
 * and a progress bar that can never fill is one nobody trusts. They are shown
 * separately so nothing is hidden by being left out.
 *
 * Pure, so the same numbers come out on the server, in a test and in the
 * optimistic update the browser does before the write lands.
 */

export interface ProgressNode {
  key: string;
  parentKey: string | null;
}

export interface Totals {
  /** Leaf descendants, or 1 when the node is itself a leaf. */
  leaves: number;
  done: number;
  learning: number;
  skipped: number;
  /** done / (leaves − skipped), 0–100, rounded. */
  percent: number;
}

export const EMPTY_TOTALS: Totals = {leaves: 0, done: 0, learning: 0, skipped: 0, percent: 0};

export function percentOf(done: number, leaves: number, skipped: number): number {
  const counted = leaves - skipped;
  if (counted <= 0) return 0;
  return Math.round((done / counted) * 100);
}

/**
 * Totals for every node, and for the document as a whole.
 *
 * One upward pass rather than a walk per node: a complete-syllabus map is
 * close to six hundred nodes and this runs on every page load.
 */
export function rollUp(
  nodes: readonly ProgressNode[],
  statuses: ReadonlyMap<string, NodeStatus>,
): {byKey: Map<string, Totals>; overall: Totals} {
  const hasChild = new Set<string>();
  for (const node of nodes) {
    if (node.parentKey) hasChild.add(node.parentKey);
  }

  const counts = new Map<
    string,
    {leaves: number; done: number; learning: number; skipped: number}
  >();
  for (const node of nodes) {
    counts.set(node.key, {leaves: 0, done: 0, learning: 0, skipped: 0});
  }

  const parentOf = new Map(nodes.map((node) => [node.key, node.parentKey]));
  const overall = {leaves: 0, done: 0, learning: 0, skipped: 0};

  for (const node of nodes) {
    if (hasChild.has(node.key)) continue;

    const status = statuses.get(node.key);
    const delta = {
      leaves: 1,
      done: status === 'DONE' ? 1 : 0,
      learning: status === 'LEARNING' ? 1 : 0,
      skipped: status === 'SKIPPED' ? 1 : 0,
    };

    overall.leaves += delta.leaves;
    overall.done += delta.done;
    overall.learning += delta.learning;
    overall.skipped += delta.skipped;

    // Up the chain. `seen` stops a key that somehow points at an ancestor of
    // itself from spinning forever — a cycle is a bug, not a crash.
    const seen = new Set<string>();
    let key: string | null = node.key;
    while (key && !seen.has(key)) {
      seen.add(key);
      const bucket = counts.get(key);
      if (bucket) {
        bucket.leaves += delta.leaves;
        bucket.done += delta.done;
        bucket.learning += delta.learning;
        bucket.skipped += delta.skipped;
      }
      key = parentOf.get(key) ?? null;
    }
  }

  const byKey = new Map<string, Totals>();
  for (const [key, bucket] of counts) {
    byKey.set(key, {
      ...bucket,
      percent: percentOf(bucket.done, bucket.leaves, bucket.skipped),
    });
  }

  return {
    byKey,
    overall: {...overall, percent: percentOf(overall.done, overall.leaves, overall.skipped)},
  };
}

/**
 * What clicking a status does.
 *
 * Clicking the status a node already has clears it, the way a toggle does, so
 * "I ticked the wrong one" is one click to fix rather than a hunt for a Reset
 * button. Choosing a different status just replaces it.
 */
export function nextStatus(
  current: NodeStatus | undefined,
  pressed: NodeStatus,
): NodeStatus | null {
  return current === pressed ? null : pressed;
}
