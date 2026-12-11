import {mkdtemp, readdir, readFile, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import type {Browser} from 'playwright';
import {pathToFileURL} from 'node:url';
import {logger} from '../logger';
import {putObject} from '../s3';
import {dziManifestKey, dziPrefix, minimapKey, rasterKey, thumbKey} from './storage';
import {readDesignSize} from './render';

/**
 * Cutting a poster into deep-zoom tiles (spec §4.3).
 *
 * The raster comes from the same page the structure did (D-75), not from the
 * PDF. That is the whole point: a hotspot's box and the pixels underneath it
 * are then the same measurement, and no amount of drift can put a highlight
 * half a card away from the thing it is highlighting.
 *
 * The posters are tall — 7,900 CSS pixels, so 15,800 at 2× — which is why
 * this is tiled at all rather than served as one image.
 */

/** 2× so the text is crisp on a lab monitor without quadrupling the bytes. */
export const TILE_SCALE = 2;
const TILE_SIZE = 256;
const TILE_OVERLAP = 1;
const TILE_QUALITY = 80;

/** Chrome refuses a screenshot taller than this, so very tall posters are cut. */
const MAX_SHOT_HEIGHT = 32000;
/** webp cannot hold an edge longer than this. */
const MAX_WEBP_EDGE = 16383;

export interface TileResult {
  imageWidth: number;
  imageHeight: number;
  tileScale: number;
  dziPrefix: string;
  thumbKey: string;
  minimapKey: string;
  tileCount: number;
  bytes: number;
}

/**
 * Renders the poster to a raster and uploads its tile pyramid.
 *
 * Takes the browser so a bulk upload of seven posters opens one.
 */
export async function buildTiles(
  browser: Browser,
  htmlPath: string,
  documentId: string,
  revision: number,
): Promise<TileResult> {
  const raster = await rasterise(browser, htmlPath);
  const image = sharp(raster, {limitInputPixels: false});
  const meta = await image.metadata();

  const prefix = dziPrefix(documentId, revision);
  const workDir = await mkdtemp(join(tmpdir(), 'roadmap-tiles-'));

  try {
    // sharp writes a DZI pyramid to disk; the files are then streamed up.
    // Doing it on disk rather than in memory keeps a 15,800px poster from
    // holding its whole pyramid in the worker at once.
    const base = join(workDir, 'poster');
    await sharp(raster, {limitInputPixels: false})
      .webp({quality: TILE_QUALITY})
      .tile({size: TILE_SIZE, overlap: TILE_OVERLAP, layout: 'dz'})
      .toFile(`${base}.dz`);

    const uploaded = await uploadTree(join(workDir, 'poster_files'), `${prefix}_files`);

    const manifest = await readFile(`${base}.dzi`, 'utf8');
    await putObject(dziManifestKey(prefix), Buffer.from(manifest), 'application/xml');

    // The index card's picture: the top of the poster, where its title is.
    const thumb = await sharp(raster, {limitInputPixels: false})
      .extract({
        left: 0,
        top: 0,
        width: meta.width ?? 1,
        height: Math.min(meta.height ?? 1, Math.round((meta.width ?? 1) * 0.8)),
      })
      .resize({width: 640})
      .webp({quality: 82})
      .toBuffer();
    const thumbAt = thumbKey(documentId, revision);
    await putObject(thumbAt, thumb, 'image/webp');

    // The whole poster, small. It is the navigator in the corner of the
    // viewer and the backdrop of the review screen, and those want different
    // sizes: 140px is all the navigator draws, but a reviewer checking that
    // a box sits on the right card cannot read 140px. 480 serves both — the
    // navigator scales it down and the file is still a few tens of
    // kilobytes.
    const minimap = await sharp(raster, {limitInputPixels: false})
      .resize({width: 480})
      .webp({quality: 72})
      .toBuffer();
    const minimapAt = minimapKey(documentId, revision);
    await putObject(minimapAt, minimap, 'image/webp');

    // The whole poster, kept so a node's card can be cut out of it on first
    // request (§7.3). webp cannot hold an edge longer than 16,383px and our
    // posters are 15,800, so a taller one is stored smaller rather than
    // refused; the crop route reads the stored width and scales to it.
    const posterRaster = await sharp(raster, {limitInputPixels: false})
      .resize({
        height: Math.min(meta.height ?? 1, MAX_WEBP_EDGE),
        withoutEnlargement: true,
      })
      .webp({quality: 86})
      .toBuffer();
    await putObject(rasterKey(documentId, revision), posterRaster, 'image/webp');

    logger.info('roadmap.tiles_built', {
      documentId,
      revision,
      width: meta.width,
      height: meta.height,
      tiles: uploaded.count,
      megabytes: Math.round((uploaded.bytes / 1024 / 1024) * 10) / 10,
    });

    return {
      imageWidth: meta.width ?? 0,
      imageHeight: meta.height ?? 0,
      tileScale: TILE_SCALE,
      dziPrefix: prefix,
      thumbKey: thumbAt,
      minimapKey: minimapAt,
      tileCount: uploaded.count,
      bytes: uploaded.bytes,
    };
  } finally {
    await rm(workDir, {recursive: true, force: true}).catch(() => undefined);
  }
}

/**
 * The poster as one PNG.
 *
 * Rendered at the width the poster declares, as the structure was (D-75), so
 * the raster is exactly `tileScale` times the coordinate space the node
 * boxes are in.
 */
async function rasterise(browser: Browser, htmlPath: string): Promise<Buffer> {
  const design = await readDesignSize(htmlPath);
  const width = design?.width ?? 1645;

  const context = await browser.newContext({
    viewport: {width, height: 1200},
    deviceScaleFactor: TILE_SCALE,
  });
  const page = await context.newPage();

  try {
    await page.goto(pathToFileURL(htmlPath).href, {waitUntil: 'networkidle'});
    await page.waitForTimeout(3500);

    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({
      width,
      height: Math.min(height, Math.floor(MAX_SHOT_HEIGHT / TILE_SCALE)),
    });
    await page.waitForTimeout(400);

    return await page.screenshot({fullPage: true, type: 'png'});
  } finally {
    await context.close();
  }
}

/** Streams a DZI directory up, keeping its level/x_y shape. */
async function uploadTree(
  localRoot: string,
  remoteRoot: string,
): Promise<{count: number; bytes: number}> {
  let count = 0;
  let bytes = 0;

  const walk = async (localDir: string, remoteDir: string): Promise<void> => {
    const entries = await readdir(localDir, {withFileTypes: true});

    // Uploaded in batches rather than one at a time: a pyramid is a few
    // thousand small files and doing them serially is minutes of waiting.
    const files = entries.filter((entry) => entry.isFile());
    for (let index = 0; index < files.length; index += 32) {
      await Promise.all(
        files.slice(index, index + 32).map(async (entry) => {
          const localPath = join(localDir, entry.name);
          const body = await readFile(localPath);
          const info = await stat(localPath);
          await putObject(`${remoteDir}/${entry.name}`, body, 'image/webp');
          count += 1;
          bytes += info.size;
        }),
      );
    }

    for (const entry of entries.filter((item) => item.isDirectory())) {
      await walk(join(localDir, entry.name), `${remoteDir}/${entry.name}`);
    }
  };

  await walk(localRoot, remoteRoot);
  return {count, bytes};
}
