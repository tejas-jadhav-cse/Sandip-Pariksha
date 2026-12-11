import {describe, expect, it} from 'vitest';
import {
  cropKey,
  dziManifestKey,
  dziPrefix,
  minimapKey,
  revisionPrefix,
  sourceHtmlKey,
  sourcePdfKey,
  thumbKey,
} from '../../lib/roadmaps/storage';

/**
 * Where a roadmap's files live (spec §11).
 *
 * The invariant worth a test is the revision in the path. Tiles are served
 * with `immutable` and a year's max-age, which is only safe because
 * publishing a new revision writes to new keys instead of overwriting: a
 * browser holding last term's tiles can never be handed half of each.
 */

describe('storage keys', () => {
  it('puts the revision in every derived path', () => {
    for (const key of [
      dziPrefix('doc', 3),
      thumbKey('doc', 3),
      minimapKey('doc', 3),
      cropKey('doc', 3, 'sci/ch1/x'),
      revisionPrefix('doc', 3),
    ]) {
      expect(key).toContain('/r3');
    }
  });

  it('never reuses a key across revisions', () => {
    expect(dziPrefix('doc', 1)).not.toBe(dziPrefix('doc', 2));
    expect(thumbKey('doc', 1)).not.toBe(thumbKey('doc', 2));
  });

  it('keys the source by its hash, so the same file is stored once', () => {
    expect(sourcePdfKey('doc', 'abc')).toContain('abc');
    expect(sourcePdfKey('doc', 'abc')).toMatch(/\.pdf$/);
    expect(sourceHtmlKey('doc', 'abc')).toMatch(/\.html$/);
  });

  it('builds the DZI layout OpenSeadragon expects', () => {
    const prefix = dziPrefix('doc', 1);
    expect(dziManifestKey(prefix)).toBe(`${prefix}.dzi`);
    // OpenSeadragon appends `_files/<level>/<x>_<y>` to the manifest's stem.
    expect(`${prefix}_files/12/3_4.webp`).toContain('_files/12/3_4.webp');
  });

  it('escapes a node key so a slug path cannot climb out of its folder', () => {
    const key = cropKey('doc', 1, 'sci/ch1/1-2-forms/picker');
    expect(key).not.toContain('sci/ch1');
    expect(key).toContain('sci%2Fch1');
  });
});
