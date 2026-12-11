import {mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {decompressSync, zipSync} from 'fflate';

/**
 * Builds the zip fixtures from Chapter 1 (M10A §3, owner's note).
 *
 * The owner's exports are single self-contained files: every font and script
 * is packed into a `__bundler/manifest` blob and referenced by a bare uuid,
 * which a loader script in the page resolves. That is one of the two shapes
 * faculty may upload — the other is an exported **folder**, zipped, whose
 * page loads its assets by relative path.
 *
 * Rather than hand-write a second poster, this unpacks the real one's
 * **fonts and stylesheet** into `assets/` and rewrites their references to
 * relative paths. The page then fetches real files over the network the way
 * an exported folder does, which is the difference worth testing: extraction,
 * choosing the entry file, and resolving a relative URL against it.
 *
 * The scripts stay packed. The poster's *content* lives in the bundler's own
 * template data and is built by its loader, so pulling the loader's own
 * modules out would mean rewriting the export format rather than unpacking
 * it — and would test our handling of a file shape nobody produces.
 *
 * It also writes three zips that must be **refused**, because the refusals
 * matter as much as the happy path.
 *
 *   pnpm exec tsx scripts/fixtures/make-zip-fixture.ts
 */

const SOURCE = 'fixtures/roadmaps/html/XII-Sci-Ch1.html';
/**
 * Fixed options for every archive here.
 *
 * The mtime matters: fflate stamps the current time by default, so rebuilding
 * the fixtures rewrote all six files and a one-file change arrived as a wall
 * of unreadable binary diff. A constant makes the output reproducible — the
 * same inputs give the same bytes, and git shows only what really changed.
 *
 * It has to be a real date in range: a zip stores the year as an offset from
 * 1980, so the obvious choice of 0 is rejected outright.
 */
const ZIP = {level: 6, mtime: new Date('2020-01-01T00:00:00Z')};

const OUT = 'fixtures/roadmaps/zips';

const write = (line = '') => process.stdout.write(`${line}\n`);

interface ManifestEntry {
  mime: string;
  compressed?: boolean;
  data: string;
}

/** Enough to name a file; the browser goes by the response's type anyway. */
const EXTENSIONS: Record<string, string> = {
  'font/woff2': 'woff2',
  'font/woff': 'woff',
  'font/ttf': 'ttf',
  'font/otf': 'otf',
  'text/javascript': 'js',
  'application/javascript': 'js',
  'text/css': 'css',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/gif': 'gif',
};

function extensionFor(mime: string): string {
  return EXTENSIONS[mime.toLowerCase()] ?? 'bin';
}

/** Lifts one `<script type="...">…</script>` body out of the document. */
function scriptBody(html: string, type: string): {body: string; start: number; end: number} | null {
  const open = html.indexOf(`<script type="${type}">`);
  if (open < 0) return null;
  const bodyStart = html.indexOf('>', open) + 1;
  const close = html.indexOf('</script>', bodyStart);
  if (close < 0) return null;
  return {body: html.slice(bodyStart, close), start: open, end: close + '</script>'.length};
}

async function main(): Promise<void> {
  const html = await readFile(SOURCE, 'utf8');

  const manifestScript = scriptBody(html, '__bundler/manifest');
  if (!manifestScript) throw new Error('No __bundler/manifest in the source poster');

  const manifest = JSON.parse(manifestScript.body) as Record<string, ManifestEntry>;
  write(`manifest: ${Object.keys(manifest).length} packed files`);

  const files: Record<string, Uint8Array> = {};
  let page = html;
  const unpacked: Record<string, ManifestEntry> = {};

  for (const [id, entry] of Object.entries(manifest)) {
    // Fonts only: they are fetched, never executed, so taking them out of
    // the blob changes how they are loaded and nothing else.
    if (!/^font\//i.test(entry.mime)) {
      unpacked[id] = entry;
      continue;
    }
    const raw = Buffer.from(entry.data, 'base64');
    // `decompressSync` sniffs the header, so a gzip, a zlib and a raw
    // deflate stream all come out the same way.
    const bytes = entry.compressed ? decompressSync(new Uint8Array(raw)) : new Uint8Array(raw);
    const path = `assets/${id}.${extensionFor(entry.mime)}`;
    files[path] = bytes;
    // Every reference is the bare uuid, in CSS `url()` and in `src=`.
    page = page.split(id).join(path);
  }

  // What is left stays packed, with the loader that reads it.
  const stillPacked = scriptBody(page, '__bundler/manifest');
  if (stillPacked) {
    page =
      page.slice(0, stillPacked.start) +
      `<script type="__bundler/manifest">${JSON.stringify(unpacked)}</script>` +
      page.slice(stillPacked.end);
  }

  // The owner asked for a separate stylesheet too: the first inline style
  // block is the page's own, so it moves out and is linked relatively.
  const styleOpen = page.indexOf('<style>');
  const styleClose = page.indexOf('</style>', styleOpen);
  if (styleOpen >= 0 && styleClose > styleOpen) {
    const css = page.slice(styleOpen + '<style>'.length, styleClose);
    files['assets/page.css'] = new TextEncoder().encode(css);
    page =
      page.slice(0, styleOpen) +
      '<link rel="stylesheet" href="assets/page.css">' +
      page.slice(styleClose + '</style>'.length);
  }

  files['index.html'] = new TextEncoder().encode(page);

  await rm(OUT, {recursive: true, force: true});
  await mkdir(OUT, {recursive: true});

  const good = zipSync(files, ZIP);
  await writeFile(join(OUT, 'ch1-folder.zip'), good);
  write(`ch1-folder.zip: ${Object.keys(files).length} entries, ${good.byteLength} bytes`);

  // --- and the three that must be refused ---------------------------------

  // One referenced file missing: the page asks for something that is not
  // there, and the failure reason has to name it.
  //
  // The stylesheet, not a font. A font is referenced from inside the
  // bundler's template data, which is script content rather than markup; the
  // stylesheet is linked from the page itself, which is how an exported
  // folder references everything.
  const missingKey = 'assets/page.css';
  if (!(missingKey in files)) throw new Error('No stylesheet to leave out');
  const withoutOne = {...files};
  delete withoutOne[missingKey];
  await writeFile(join(OUT, 'bad-missing-asset.zip'), zipSync(withoutOne, ZIP));
  write(`bad-missing-asset.zip: left out ${missingKey}`);

  // A font the page asks for only from inside its own script data. The
  // markup scan cannot see that reference, so this one is caught only by
  // watching the page load — which is the point of having it.
  const fontKey = Object.keys(files).find((name) => name.endsWith('.woff2'));
  if (!fontKey) throw new Error('No font asset to leave out');
  const withoutFont = {...files};
  delete withoutFont[fontKey];
  await writeFile(join(OUT, 'bad-missing-font.zip'), zipSync(withoutFont, ZIP));
  write(`bad-missing-font.zip: left out ${fontKey}`);

  // A real poster that happens to reach outside itself. Not a refusal — it
  // renders — but the viewer's CSP will not let a student's browser fetch it,
  // so the teacher has to be told before they think it is fine.
  const reaching = {...files};
  reaching['index.html'] = new TextEncoder().encode(
    page.replace(
      '<meta charset="utf-8">',
      '<meta charset="utf-8">' +
        '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree">',
    ),
  );
  await writeFile(join(OUT, 'warn-outside-origin.zip'), zipSync(reaching, ZIP));
  write('warn-outside-origin.zip: the real poster plus a Google Fonts link');

  // An entry that climbs out of the folder it is extracted into.
  await writeFile(
    join(OUT, 'bad-zip-slip.zip'),
    zipSync(
      {
        'index.html': new TextEncoder().encode('<html><body>ok</body></html>'),
        '../escaped.html': new TextEncoder().encode('<html><body>nope</body></html>'),
      },
      ZIP,
    ),
  );
  write('bad-zip-slip.zip: contains ../escaped.html');

  // Two pages and no index: there is no way to know which one is the poster.
  await writeFile(
    join(OUT, 'bad-two-pages.zip'),
    zipSync(
      {
        'first.html': new TextEncoder().encode('<html><body>one</body></html>'),
        'second.html': new TextEncoder().encode('<html><body>two</body></html>'),
      },
      ZIP,
    ),
  );
  write('bad-two-pages.zip: first.html and second.html, no index.html');

  // The folder our own thumbnail and PDFs live in, inside the revision
  // prefix. Letting it through would mean one overwriting the other.
  await writeFile(
    join(OUT, 'bad-reserved-folder.zip'),
    zipSync(
      {
        'index.html': new TextEncoder().encode('<html><body>ok</body></html>'),
        '_lms/roadmap.pdf': new TextEncoder().encode('%PDF-1.4 not really'),
      },
      ZIP,
    ),
  );
  write('bad-reserved-folder.zip: contains _lms/roadmap.pdf');
}

await main();
