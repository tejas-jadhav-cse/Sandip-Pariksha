/**
 * Where a roadmap's files live (spec §11).
 *
 * Every key carries the document id and the revision, which is what lets the
 * tiles be cached forever: publishing a new revision writes to new keys
 * rather than overwriting, so a browser holding last term's tiles can never
 * be served half of each.
 *
 * Nothing here is public. Files are streamed through the app behind an auth
 * check (D-33), so these are internal keys and never URLs.
 */

export const ROADMAP_PREFIX = 'roadmaps';

export function sourcePdfKey(documentId: string, sha256: string): string {
  return `${ROADMAP_PREFIX}/${documentId}/source/${sha256}.pdf`;
}

export function sourceHtmlKey(documentId: string, sha256: string): string {
  return `${ROADMAP_PREFIX}/${documentId}/source/${sha256}.html`;
}

/** The DZI pyramid's root. OpenSeadragon appends `_files/<level>/<x>_<y>`. */
export function dziPrefix(documentId: string, revision: number): string {
  return `${ROADMAP_PREFIX}/${documentId}/r${revision}/tiles`;
}

export function tileKey(
  prefix: string,
  level: number,
  x: number,
  y: number,
  extension = 'webp',
): string {
  return `${prefix}_files/${level}/${x}_${y}.${extension}`;
}

export function dziManifestKey(prefix: string): string {
  return `${prefix}.dzi`;
}

export function thumbKey(documentId: string, revision: number): string {
  return `${ROADMAP_PREFIX}/${documentId}/r${revision}/thumb.webp`;
}

export function minimapKey(documentId: string, revision: number): string {
  return `${ROADMAP_PREFIX}/${documentId}/r${revision}/minimap.webp`;
}

/**
 * The whole poster as one image, kept only so node crops can be cut from it.
 *
 * The tiles cannot serve this: cutting one card out of a pyramid means
 * finding which tiles it spans, stitching them and trimming the overlap,
 * which is more code and more wrong than keeping the original around. It is
 * a few megabytes per revision and nothing ever downloads it.
 */
export function rasterKey(documentId: string, revision: number): string {
  return `${ROADMAP_PREFIX}/${documentId}/r${revision}/poster.webp`;
}

/**
 * A single node's card, cut out of the raster.
 *
 * Made on first request rather than at ingest: a chapter poster has 142
 * nodes and most are never opened, so cutting them all up front would be
 * minutes of work for images nobody looks at.
 */
export function cropKey(documentId: string, revision: number, nodeKey: string): string {
  return `${ROADMAP_PREFIX}/${documentId}/r${revision}/crops/${encodeURIComponent(nodeKey)}.webp`;
}

/** Everything belonging to one revision, for tidying an archived one away. */
export function revisionPrefix(documentId: string, revision: number): string {
  return `${ROADMAP_PREFIX}/${documentId}/r${revision}/`;
}
