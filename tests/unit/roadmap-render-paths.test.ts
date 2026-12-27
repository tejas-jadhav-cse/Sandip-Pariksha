import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {describe, expect, it, vi} from 'vitest';
import {type IngestQueue, enqueueRoadmapIngest} from '../../lib/roadmaps/queue';
import {filePathOf, isOwnResource, relativeName} from '../../lib/roadmaps/render';

/** The two faults that stopped every roadmap on the first server (D-170). */

describe('filePathOf', () => {
  it('keeps the leading slash of a Linux path', () => {
    expect(filePathOf('file:///tmp/roadmap-a/index.html', false)).toBe('/tmp/roadmap-a/index.html');
  });

  it('reads a Windows path, spaces included', () => {
    expect(filePathOf('file:///C:/Temp/my%20map/index.html', true)).toBe(
      'C:\\Temp\\my map\\index.html',
    );
  });
});

describe('isOwnResource', () => {
  const root = join(tmpdir(), 'roadmap-a');
  const url = (...parts: string[]) => pathToFileURL(join(root, ...parts)).href;
  const page = url('index.html');

  it('allows the page and the files beside it', () => {
    expect(isOwnResource(page, page, root)).toBe(true);
    expect(isOwnResource(page, url('assets', 'a b.woff2'), root)).toBe(true);
    expect(relativeName(url('assets', 'a b.woff2'), root)).toBe('assets/a b.woff2');
  });

  it('refuses every other file on the disk, and the network', () => {
    expect(isOwnResource(page, url('..', 'other', 'x.html'), root)).toBe(false);
    expect(isOwnResource(page, url('..', 'roadmap-ab', 'x.html'), root)).toBe(false);
    expect(isOwnResource(page, 'file:///etc/passwd', root)).toBe(false);
    expect(isOwnResource(page, 'http://169.254.169.254/latest', root)).toBe(false);
  });
});

describe('enqueueRoadmapIngest', () => {
  function queueWith(state: string | null) {
    const remove = vi.fn(async () => undefined);
    const add = vi.fn(async () => undefined);
    const getJob = vi.fn(async () => (state ? {getState: async () => state, remove} : undefined));
    return {remove, add, queue: {add, getJob} as unknown as IngestQueue};
  }

  it('clears a finished job so the same revision can be tried again', async () => {
    for (const state of ['failed', 'completed']) {
      const {remove, add, queue} = queueWith(state);
      await enqueueRoadmapIngest('cm1abc', 1, queue);
      expect(remove, state).toHaveBeenCalledOnce();
      expect(add, state).toHaveBeenCalledOnce();
    }
  });

  it('leaves a waiting or running job alone', async () => {
    for (const state of ['active', 'waiting', 'delayed', null]) {
      const {remove, queue} = queueWith(state);
      await enqueueRoadmapIngest('cm1abc', 1, queue);
      expect(remove, String(state)).not.toHaveBeenCalled();
    }
  });
});
