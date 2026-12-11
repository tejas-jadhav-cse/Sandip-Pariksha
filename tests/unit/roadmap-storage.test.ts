import {describe, expect, it} from 'vitest';
import {assetObjectKey} from '../../lib/roadmaps/token';
import {roadmapIngestJobId} from '../../lib/roadmaps/queue';
import {revisionPrefix} from '../../lib/roadmaps/revisions';
import {
  DERIVED_FOLDER,
  bundleFileKey,
  isReservedPath,
  roadmapKeys,
  sourceKey,
} from '../../lib/roadmaps/storage';

/**
 * Where a roadmap's files live (M10A §3).
 *
 * Two rules do the work here, and both are the kind that fail silently.
 *
 * Everything belonging to a revision sits under that revision's prefix, so
 * retiring it is one listing and one loop — a derived file outside the prefix
 * would survive the sweep for ever as an orphan nobody ever looks for.
 *
 * And the files we generate cannot share a name with a file the teacher
 * uploaded, because the bundle keeps its own paths (R-2) and one would
 * quietly overwrite the other.
 */

describe('roadmapKeys', () => {
  it('keeps every file under the revision prefix, so the sweep finds it', () => {
    const keys = roadmapKeys('cm1abc', 3);
    expect(keys.prefix).toBe('roadmaps/cm1abc/3/');
    for (const key of [keys.thumb, keys.pdf, keys.printPdf]) {
      expect(key.startsWith(keys.prefix), key).toBe(true);
    }
    expect(sourceKey('cm1abc', 3, 'zip').startsWith(keys.prefix)).toBe(true);
  });

  it('gives the two PDFs different names', () => {
    const keys = roadmapKeys('cm1abc', 1);
    expect(keys.pdf).not.toBe(keys.printPdf);
  });

  it('separates revisions completely', () => {
    const first = roadmapKeys('cm1abc', 1);
    const second = roadmapKeys('cm1abc', 2);
    expect(second.thumb.startsWith(first.prefix)).toBe(false);
    expect(revisionPrefix('cm1abc', 2)).toBe(second.prefix);
  });

  it('refuses to build a source key from a made-up extension', () => {
    expect(sourceKey('cm1abc', 1, '../../etc')).toContain('source.bin');
    expect(sourceKey('cm1abc', 1, 'ZIP')).toContain('source.zip');
  });
});

describe('the reserved folder', () => {
  it('is only the first segment', () => {
    expect(isReservedPath(`${DERIVED_FOLDER}/thumb.webp`)).toBe(true);
    expect(isReservedPath(`assets/${DERIVED_FOLDER}/thumb.webp`)).toBe(false);
    expect(isReservedPath('index.html')).toBe(false);
  });

  it('is where every derived file goes, and nowhere a bundle file can reach', () => {
    const keys = roadmapKeys('cm1abc', 1);
    const prefix = revisionPrefix('cm1abc', 1);
    for (const key of [keys.thumb, keys.pdf, keys.printPdf]) {
      expect(isReservedPath(key.slice(prefix.length)), key).toBe(true);
    }
    // And a bundle file lands outside it, because the zip reader refuses
    // any upload that uses the name.
    expect(bundleFileKey('cm1abc', 1, 'assets/page.css')).toBe('roadmaps/cm1abc/1/assets/page.css');
  });
});

describe('the origin and the writer agree', () => {
  it('maps a request path back to the key the job wrote', () => {
    // H3 derives the key from the URL rather than looking it up. If these two
    // ever disagree, every roadmap serves 404 and nothing says why.
    for (const path of ['index.html', 'assets/page.css', 'assets/fonts/a.woff2']) {
      expect(assetObjectKey('cm1abc', 4, path)).toBe(bundleFileKey('cm1abc', 4, path));
    }
  });
});

describe('roadmapIngestJobId', () => {
  it('is per revision, so a second upload is a second render', () => {
    expect(roadmapIngestJobId('cm1abc', 1)).not.toBe(roadmapIngestJobId('cm1abc', 2));
  });

  it('has no colon, which BullMQ refuses in a custom id', () => {
    expect(roadmapIngestJobId('cm1abc', 2)).not.toContain(':');
  });
});
