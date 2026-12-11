import type {NodeStatus} from '@prisma/client';
import {describe, expect, it} from 'vitest';
import {nextStatus, percentOf, type ProgressNode, rollUp} from '../../lib/roadmaps/progress';

/**
 * The progress roll-up (M10A §3).
 *
 * The rule that matters: a skipped topic leaves the denominator rather than
 * counting against the student, so a roadmap a teacher has told a class to
 * skip parts of can still reach 100%.
 */

const TREE: ProgressNode[] = [
  {key: 'ch1', parentKey: null},
  {key: 'ch1/a', parentKey: 'ch1'},
  {key: 'ch1/a/1', parentKey: 'ch1/a'},
  {key: 'ch1/a/2', parentKey: 'ch1/a'},
  {key: 'ch1/b', parentKey: 'ch1'},
  {key: 'ch1/b/1', parentKey: 'ch1/b'},
  {key: 'ch2', parentKey: null},
  {key: 'ch2/a', parentKey: 'ch2'},
];

function statuses(entries: Record<string, NodeStatus>): Map<string, NodeStatus> {
  return new Map(Object.entries(entries));
}

describe('percentOf', () => {
  it('counts only the leaves that are not skipped', () => {
    expect(percentOf(3, 10, 0)).toBe(30);
    expect(percentOf(3, 10, 4)).toBe(50);
  });

  it('reaches 100 when everything left is done', () => {
    expect(percentOf(6, 10, 4)).toBe(100);
  });

  it('is zero rather than a division by zero when everything is skipped', () => {
    expect(percentOf(0, 4, 4)).toBe(0);
    expect(percentOf(0, 0, 0)).toBe(0);
  });
});

describe('rollUp', () => {
  it('counts leaves, not nodes', () => {
    const {overall} = rollUp(TREE, statuses({}));
    // ch1/a/1, ch1/a/2, ch1/b/1, ch2/a — the four with no children of their own.
    expect(overall.leaves).toBe(4);
  });

  it('adds a leaf to every ancestor', () => {
    const {byKey} = rollUp(TREE, statuses({'ch1/a/1': 'DONE'}));
    expect(byKey.get('ch1/a')!.done).toBe(1);
    expect(byKey.get('ch1')!.done).toBe(1);
    expect(byKey.get('ch2')!.done).toBe(0);
  });

  it('counts a leaf that is itself a chapter', () => {
    const {byKey} = rollUp(TREE, statuses({'ch2/a': 'LEARNING'}));
    expect(byKey.get('ch2')!.leaves).toBe(1);
    expect(byKey.get('ch2')!.learning).toBe(1);
  });

  it('keeps skipped out of the percentage but still reports it', () => {
    const {byKey} = rollUp(
      TREE,
      statuses({'ch1/a/1': 'DONE', 'ch1/a/2': 'SKIPPED', 'ch1/b/1': 'DONE'}),
    );
    const chapter = byKey.get('ch1')!;
    expect(chapter.leaves).toBe(3);
    expect(chapter.skipped).toBe(1);
    expect(chapter.done).toBe(2);
    expect(chapter.percent).toBe(100);
  });

  it('ignores a status on a node that has children', () => {
    // A student can only tick leaves; a stale row on a branch must not add to
    // the totals twice.
    const {overall} = rollUp(TREE, statuses({'ch1/a': 'DONE'}));
    expect(overall.done).toBe(0);
  });

  it('gives every node a row, even one that was never touched', () => {
    const {byKey} = rollUp(TREE, statuses({}));
    for (const node of TREE) expect(byKey.has(node.key)).toBe(true);
  });

  it('survives a cycle rather than hanging', () => {
    const cyclic: ProgressNode[] = [
      {key: 'a', parentKey: 'b'},
      {key: 'b', parentKey: 'a'},
      {key: 'c', parentKey: 'b'},
    ];
    const {overall} = rollUp(cyclic, statuses({c: 'DONE'}));
    expect(overall.leaves).toBe(1);
    expect(overall.done).toBe(1);
  });

  it('handles an empty roadmap', () => {
    const {overall} = rollUp([], statuses({}));
    expect(overall).toEqual({leaves: 0, done: 0, learning: 0, skipped: 0, percent: 0});
  });
});

describe('nextStatus', () => {
  it('clears the status that is already set, so a wrong tick is one click back', () => {
    expect(nextStatus('DONE', 'DONE')).toBeNull();
  });

  it('replaces a different one', () => {
    expect(nextStatus('LEARNING', 'DONE')).toBe('DONE');
    expect(nextStatus(undefined, 'SKIPPED')).toBe('SKIPPED');
  });
});
