import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {
  isSafeEntryPath,
  missingReferences,
  readZipBundle,
  refusalMessage,
  singleFileBundle,
} from '../../lib/roadmaps/bundle';

/**
 * Reading what a teacher uploaded (M10A §3).
 *
 * The zips here are built from the real Chapter 1 poster by
 * `scripts/fixtures/make-zip-fixture.mts`, so the good one is the same poster
 * reached through relative files instead of a packed blob, and the bad ones
 * are the three ways an archive goes wrong.
 */

const zip = (name: string) => new Uint8Array(readFileSync(`fixtures/roadmaps/zips/${name}`));

describe('a single HTML file', () => {
  it('is its own entry', () => {
    const result = singleFileBundle('poster.html', new TextEncoder().encode('<html></html>'));
    expect(result.ok && result.bundle.entryFile).toBe('index.html');
  });

  it('is refused when it is not HTML at all', () => {
    const result = singleFileBundle('poster.pdf', new Uint8Array([1, 2, 3]));
    expect(result.ok).toBe(false);
  });

  it('is refused when it is empty', () => {
    expect(singleFileBundle('poster.html', new Uint8Array()).ok).toBe(false);
  });
});

describe('the exported folder', () => {
  it('opens, and index.html is the page', () => {
    const result = readZipBundle(zip('ch1-folder.zip'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.bundle.entryFile).toBe('index.html');
    // The fonts and the stylesheet came out of the blob and are real files.
    const names = Object.keys(result.bundle.files).sort();
    expect(names).toContain('assets/page.css');
    expect(names.filter((name) => name.endsWith('.woff2')).length).toBe(2);
  });

  it('has every file its page asks for', () => {
    const result = readZipBundle(zip('ch1-folder.zip'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(missingReferences(result.bundle)).toEqual([]);
  });
});

describe('an archive that must be refused', () => {
  it('names the file a page needs and the zip does not have', () => {
    const result = readZipBundle(zip('bad-missing-asset.zip'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // It opens — nothing is wrong with the archive. What is wrong is that the
    // page would render blank, so the reference is named before anything runs.
    const missing = missingReferences(result.bundle);
    expect(missing).toEqual(['assets/page.css']);
  });

  it('refuses an entry that climbs out of its own folder', () => {
    const result = readZipBundle(zip('bad-zip-slip.zip'));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refusal.reason).toBe('zip-slip');
    expect(refusalMessage(result.refusal)).toContain('outside its own folder');
  });

  it('refuses a folder named after the one our own files use', () => {
    // The bundle and the thumbnail share a storage prefix, so an export
    // carrying this folder would overwrite the generated files or be
    // overwritten by them — and the poster would render with a hole in it.
    const result = readZipBundle(zip('bad-reserved-folder.zip'));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refusal).toMatchObject({reason: 'reserved', path: '_lms/roadmap.pdf'});
    expect(refusalMessage(result.refusal)).toContain('Rename it');
  });

  it('asks which page to open when there are two and no index', () => {
    const result = readZipBundle(zip('bad-two-pages.zip'));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refusal).toMatchObject({
      reason: 'choose-entry',
      candidates: ['first.html', 'second.html'],
    });
    expect(refusalMessage(result.refusal)).toContain('first.html');
  });
});

describe('isSafeEntryPath', () => {
  it('accepts the shapes an export actually produces', () => {
    for (const path of ['index.html', 'assets/page.css', 'assets/fonts/a.woff2']) {
      expect(isSafeEntryPath(path), path).toBe(true);
    }
  });

  it('refuses everything that leaves the folder', () => {
    for (const path of [
      '../escaped.html',
      'assets/../../escaped.html',
      '/etc/passwd',
      'C:/Windows/system32',
      'assets\\win.html',
      'a\0b.html',
      '',
      './index.html',
    ]) {
      expect(isSafeEntryPath(path), path).toBe(false);
    }
  });
});

describe('missingReferences', () => {
  const text = (value: string) => new TextEncoder().encode(value);

  it('leaves absolute, data and blob URLs alone', () => {
    const bundle = {
      entryFile: 'index.html',
      files: {
        'index.html': text(
          '<img src="https://example.com/a.png"><img src="data:image/png;base64,AA">' +
            '<script src="blob:x"></script><a href="#top">top</a>',
        ),
      },
    };
    expect(missingReferences(bundle)).toEqual([]);
  });

  it('resolves a relative path against the file that asked for it', () => {
    const bundle = {
      entryFile: 'index.html',
      files: {
        'index.html': text('<link rel="stylesheet" href="assets/page.css">'),
        'assets/page.css': text('@font-face { src: url("../fonts/a.woff2"); }'),
      },
    };
    expect(missingReferences(bundle)).toEqual(['fonts/a.woff2']);
  });

  it('ignores a query string and a fragment', () => {
    const bundle = {
      entryFile: 'index.html',
      files: {
        'index.html': text('<script src="app.js?v=2"></script>'),
        'app.js': text(''),
      },
    };
    expect(missingReferences(bundle)).toEqual([]);
  });
});
