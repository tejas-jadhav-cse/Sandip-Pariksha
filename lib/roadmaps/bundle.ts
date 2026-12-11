import {unzipSync} from 'fflate';
import {DERIVED_FOLDER, isReservedPath} from './storage';

/**
 * Reading what a teacher uploaded (M10A §3).
 *
 * Two shapes arrive: a single self-contained `.html`, which is what the
 * design tool exports by default, or a `.zip` of an exported folder — an
 * entry page plus the fonts, styles, scripts and images it loads by relative
 * path.
 *
 * Everything here refuses rather than guesses. A zip is somebody else's
 * archive, and the three things that go wrong with archives — an entry that
 * climbs out of the folder, a file type that should not be served, and no way
 * to tell which page is *the* page — are each answered with a reason a
 * teacher can act on rather than a stack trace.
 */

/** §3: what a roadmap bundle may contain. */
export const ALLOWED_EXTENSIONS = new Set([
  'html',
  'htm',
  'css',
  'js',
  'json',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'svg',
  'gif',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'mp4',
  'webm',
]);

/** 50 MB per upload, as §3 asks. */
export const MAX_BUNDLE_BYTES = 50 * 1024 * 1024;

export interface Bundle {
  files: Record<string, Uint8Array>;
  entryFile: string;
}

export type BundleRefusal =
  | {reason: 'empty'}
  | {reason: 'too-big'; bytes: number}
  | {reason: 'unreadable'}
  /** An entry whose path climbs out of where it is extracted. */
  | {reason: 'zip-slip'; path: string}
  | {reason: 'disallowed'; path: string}
  /** An entry in the folder our own thumbnail and PDFs live in. */
  | {reason: 'reserved'; path: string}
  | {reason: 'no-html'}
  /** Several pages and no `index.html`: the uploader has to choose. */
  | {reason: 'choose-entry'; candidates: string[]};

export type BundleResult = {ok: true; bundle: Bundle} | {ok: false; refusal: BundleRefusal};

function extensionOf(path: string): string {
  const name = path.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/**
 * Whether a path stays inside the folder it is extracted into.
 *
 * Checked on the **declared** name, before anything is written: a zip entry
 * called `../../etc/passwd` is not a file to sanitise, it is an archive to
 * refuse.
 */
export function isSafeEntryPath(path: string): boolean {
  if (!path || path.length > 512) return false;
  if (path.startsWith('/') || path.startsWith('\\')) return false;
  // A Windows drive letter is absolute too.
  if (/^[a-zA-Z]:/.test(path)) return false;
  if (path.includes('\\')) return false;
  if (path.includes('\0')) return false;
  return !path.split('/').some((part) => part === '..' || part === '.' || part === '');
}

/** The single-file case: one `.html`, and it is its own entry. */
export function singleFileBundle(name: string, bytes: Uint8Array): BundleResult {
  if (bytes.byteLength === 0) return {ok: false, refusal: {reason: 'empty'}};
  if (bytes.byteLength > MAX_BUNDLE_BYTES) {
    return {ok: false, refusal: {reason: 'too-big', bytes: bytes.byteLength}};
  }
  const extension = extensionOf(name);
  if (extension !== 'html' && extension !== 'htm') {
    return {ok: false, refusal: {reason: 'no-html'}};
  }
  return {ok: true, bundle: {files: {'index.html': bytes}, entryFile: 'index.html'}};
}

export function readZipBundle(zip: Uint8Array): BundleResult {
  if (zip.byteLength === 0) return {ok: false, refusal: {reason: 'empty'}};
  if (zip.byteLength > MAX_BUNDLE_BYTES) {
    return {ok: false, refusal: {reason: 'too-big', bytes: zip.byteLength}};
  }

  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(zip);
  } catch {
    return {ok: false, refusal: {reason: 'unreadable'}};
  }

  const files: Record<string, Uint8Array> = {};
  for (const [path, bytes] of Object.entries(raw)) {
    // Directory entries carry no bytes and no meaning here.
    if (path.endsWith('/')) continue;
    if (!isSafeEntryPath(path)) return {ok: false, refusal: {reason: 'zip-slip', path}};
    // Checked before the extension, because the name is reserved whatever the
    // file is. The bundle shares a storage prefix with the thumbnail and the
    // PDFs we generate; an export carrying this folder would overwrite them,
    // or be overwritten by them, and the poster would render with a hole in
    // it. "Rename this folder" is also the more useful of the two sentences.
    if (isReservedPath(path)) return {ok: false, refusal: {reason: 'reserved', path}};
    if (!ALLOWED_EXTENSIONS.has(extensionOf(path))) {
      return {ok: false, refusal: {reason: 'disallowed', path}};
    }
    files[path] = bytes;
  }

  const pages = Object.keys(files).filter((path) => /\.html?$/i.test(path));
  if (pages.length === 0) return {ok: false, refusal: {reason: 'no-html'}};

  // `index.html` at the root wins; a single page needs no choosing; anything
  // else is the uploader's call.
  const index = pages.find((path) => path.toLowerCase() === 'index.html');
  if (index) return {ok: true, bundle: {files, entryFile: index}};
  if (pages.length === 1) return {ok: true, bundle: {files, entryFile: pages[0]!}};
  return {ok: false, refusal: {reason: 'choose-entry', candidates: pages.sort()}};
}

/**
 * Relative references the bundle does not contain.
 *
 * A page whose script or stylesheet is missing renders as a blank canvas and
 * ingests as an empty roadmap, which is the worst kind of failure: it looks
 * like it worked. So the references are read out of the HTML and the CSS
 * before anything is rendered, and a missing one is named.
 *
 * Absolute URLs, `data:` and `blob:` are somebody else's business and are
 * left alone.
 */
export function missingReferences(bundle: Bundle): string[] {
  const decoder = new TextDecoder();
  const missing = new Set<string>();

  const resolve = (from: string, reference: string): string | null => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(reference)) return null; // http:, data:, blob:
    if (reference.startsWith('//') || reference.startsWith('#')) return null;

    const base = from.split('/').slice(0, -1);
    const parts = reference.split('?')[0]!.split('#')[0]!.split('/');
    const out = reference.startsWith('/') ? [] : [...base];
    for (const part of parts) {
      if (part === '' || part === '.') continue;
      if (part === '..') out.pop();
      else out.push(part);
    }
    return out.join('/');
  };

  const scan = (path: string, text: string) => {
    // Script bodies are not markup. Minified code is full of `url(n)` and
    // `src=` in string literals, and reading those as references produced
    // files called "i" and "n".
    const markup = /\.css$/i.test(path)
      ? text
      : text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');

    const references = [
      ...[...markup.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]!),
      ...[...markup.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map((m) => m[1]!),
    ];

    for (const reference of references) {
      const trimmed = reference.trim();
      // A reference names a file. Anything without an extension is a route,
      // a template placeholder or a variable, and not ours to check.
      if (!/\.[a-z0-9]{2,5}($|[?#])/i.test(trimmed)) continue;
      const target = resolve(path, trimmed);
      if (!target) continue;
      if (!(target in bundle.files)) missing.add(target);
    }
  };

  for (const [path, bytes] of Object.entries(bundle.files)) {
    if (!/\.(html?|css)$/i.test(path)) continue;
    scan(path, decoder.decode(bytes));
  }

  return [...missing].sort();
}

/** The sentence a teacher reads when a bundle cannot be used. */
export function refusalMessage(refusal: BundleRefusal): string {
  switch (refusal.reason) {
    case 'empty':
      return 'That file is empty.';
    case 'too-big':
      return `That file is ${Math.round(refusal.bytes / 1024 / 1024)} MB; the limit is 50 MB.`;
    case 'unreadable':
      return 'That zip could not be opened.';
    case 'zip-slip':
      return `That zip has an entry outside its own folder: ${refusal.path}`;
    case 'disallowed':
      return `A roadmap may not contain ${refusal.path}`;
    case 'reserved':
      return `A roadmap may not have a folder called "${DERIVED_FOLDER}" — that name is used for the thumbnail and the PDFs. Rename it and upload again: ${refusal.path}`;
    case 'no-html':
      return 'There is no HTML page in that upload.';
    case 'choose-entry':
      return `That zip has ${refusal.candidates.length} pages and no index.html — pick the one to open: ${refusal.candidates.join(', ')}`;
  }
}
