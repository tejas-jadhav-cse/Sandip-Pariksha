import {revisionPrefix} from './revisions';

/**
 * Where a roadmap's files live (M10A §3).
 *
 * One prefix per revision, `roadmaps/<assetId>/<revision>/`, chosen in H3 so
 * the origin can turn a request into a storage key without a database round
 * trip. The uploaded bundle keeps its own relative paths inside that prefix,
 * because the page fetches them by those paths and nothing may rewrite them
 * (R-2).
 *
 * Which leaves the files **we** make — the thumbnail, the two PDFs, the
 * original upload — needing somewhere that cannot collide with a file the
 * teacher uploaded. An export containing `thumb.webp` would otherwise be
 * silently overwritten by ours, and the poster would render with a hole in
 * it. So they go in a reserved folder, and a bundle that uses that name is
 * refused rather than merged.
 *
 * Everything stays under the revision prefix so the sweep in `revisions.ts`
 * removes a retired revision whole, with one listing.
 */

/** The one folder name a bundle may not use. */
export const DERIVED_FOLDER = '_lms';

export interface RoadmapKeys {
  prefix: string;
  thumb: string;
  /**
   * The whole poster as one PNG, cropped per request by "Print this view".
   *
   * Derived from the id and the revision rather than stored in a column, the
   * same way H3 turns a request path into a storage key: the prefix is
   * `<assetId>/<revision>` by construction, so there is nothing a column
   * could say that the row does not already imply — and one less thing that
   * can disagree with where the file actually is.
   */
  raster: string;
  /** The poster on one tall page — "Download PDF". */
  pdf: string;
  /** The poster across A4 pages — "Print". */
  printPdf: string;
}

export function roadmapKeys(assetId: string, revision: number): RoadmapKeys {
  const prefix = revisionPrefix(assetId, revision);
  const derived = `${prefix}${DERIVED_FOLDER}/`;
  return {
    prefix,
    thumb: `${derived}thumb.webp`,
    raster: `${derived}poster.png`,
    pdf: `${derived}roadmap.pdf`,
    printPdf: `${derived}roadmap-print.pdf`,
  };
}

/**
 * Where the upload is parked between the request and the render.
 *
 * Kept after a successful render too: a re-render — a fixed extractor, a new
 * print layout — then costs a job rather than asking a teacher to find the
 * file again.
 */
export function sourceKey(assetId: string, revision: number, extension: string): string {
  const safe = /^[a-z0-9]{1,8}$/i.test(extension) ? extension.toLowerCase() : 'bin';
  return `${revisionPrefix(assetId, revision)}${DERIVED_FOLDER}/source.${safe}`;
}

/** A bundle file's key. The path is the page's own, unchanged. */
export function bundleFileKey(assetId: string, revision: number, path: string): string {
  return `${revisionPrefix(assetId, revision)}${path}`;
}

/** Whether an uploaded path would land in the reserved folder. */
export function isReservedPath(path: string): boolean {
  return path.split('/')[0] === DERIVED_FOLDER;
}
