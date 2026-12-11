import {describe, expect, it} from 'vitest';
import {replaceRevision, revisionPrefix} from '../../lib/roadmaps/revisions';

/**
 * Replacing a roadmap (M10A §3 step 6).
 *
 * The order is the whole test: live first, sweep second. The other way round
 * leaves a window where the row points at files that are already gone, and
 * every student with the page open gets a broken roadmap rather than the old
 * one.
 */

function storage(keys: string[], failOn: string[] = []) {
  const removed: string[] = [];
  return {
    removed,
    api: {
      list: async (prefix: string) => keys.filter((key) => key.startsWith(prefix)),
      remove: async (key: string) => {
        if (failOn.includes(key)) throw new Error('storage said no');
        removed.push(key);
      },
    },
  };
}

const OLD = revisionPrefix('asset-1', 1);
const NEW = revisionPrefix('asset-1', 2);

describe('replaceRevision', () => {
  it('goes live before it deletes anything', async () => {
    const order: string[] = [];
    const files = storage([`${OLD}index.html`, `${OLD}assets/a.png`, `${NEW}index.html`]);

    await replaceRevision({
      assetId: 'asset-1',
      previousRevision: 1,
      goLive: async () => {
        order.push('live');
      },
      storage: {
        list: files.api.list,
        remove: async (key) => {
          order.push(`delete:${key}`);
          await files.api.remove(key);
        },
      },
    });

    expect(order[0]).toBe('live');
    expect(order).toHaveLength(3);
  });

  it('sweeps only the old revision, never the new one', async () => {
    const files = storage([`${OLD}index.html`, `${OLD}assets/a.png`, `${NEW}index.html`]);

    const result = await replaceRevision({
      assetId: 'asset-1',
      previousRevision: 1,
      goLive: async () => undefined,
      storage: files.api,
    });

    expect(result).toMatchObject({live: true, deleted: 2, leftBehind: []});
    expect(files.removed.sort()).toEqual([`${OLD}assets/a.png`, `${OLD}index.html`]);
    expect(files.removed).not.toContain(`${NEW}index.html`);
  });

  it('deletes nothing when going live fails', async () => {
    const files = storage([`${OLD}index.html`]);

    await expect(
      replaceRevision({
        assetId: 'asset-1',
        previousRevision: 1,
        goLive: async () => {
          throw new Error('the database said no');
        },
        storage: files.api,
      }),
    ).rejects.toThrow('the database said no');

    expect(files.removed).toEqual([]);
  });

  it('has nothing to sweep on a first upload', async () => {
    const files = storage([`${NEW}index.html`]);
    const result = await replaceRevision({
      assetId: 'asset-1',
      previousRevision: null,
      goLive: async () => undefined,
      storage: files.api,
    });
    expect(result).toEqual({live: true, deleted: 0, leftBehind: []});
    expect(files.removed).toEqual([]);
  });

  it('leaves a file it cannot delete behind rather than failing the swap', async () => {
    const files = storage([`${OLD}a.png`, `${OLD}b.png`], [`${OLD}b.png`]);

    const result = await replaceRevision({
      assetId: 'asset-1',
      previousRevision: 1,
      goLive: async () => undefined,
      storage: files.api,
    });

    // The new revision is live either way; an orphan costs storage, nothing
    // more.
    expect(result.live).toBe(true);
    expect(result.deleted).toBe(1);
    expect(result.leftBehind).toEqual([`${OLD}b.png`]);
  });

  it('refuses to delete a key the listing invented outside the revision', async () => {
    const result = await replaceRevision({
      assetId: 'asset-1',
      previousRevision: 1,
      goLive: async () => undefined,
      storage: {
        list: async () => [`${OLD}a.png`, 'roadmaps/other-asset/1/a.png'],
        remove: async () => undefined,
      },
    });

    expect(result.deleted).toBe(1);
    expect(result.leftBehind).toEqual(['roadmaps/other-asset/1/a.png']);
  });

  it('survives a storage that cannot even be listed', async () => {
    const result = await replaceRevision({
      assetId: 'asset-1',
      previousRevision: 1,
      goLive: async () => undefined,
      storage: {
        list: async () => {
          throw new Error('storage is away');
        },
        remove: async () => undefined,
      },
    });

    expect(result).toEqual({live: true, deleted: 0, leftBehind: []});
  });
});
