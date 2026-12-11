import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {NodeLevel, RoadmapKind, RoadmapStatus} from '@prisma/client';
import {logger} from '../logger';
import {prisma} from '../prisma';
import {getObject} from '../s3';
import {extractChapter, type ChapterResult} from './extract-chapter';
import {extractComplete, type CompleteResult} from './extract-complete';
import {keyChapter, keyComplete} from './keys';
import {snapshotWith} from './render';
import {buildTiles} from './tiles';
import type {Box, PosterSnapshot} from './types';

/**
 * Turning an uploaded poster into a reviewable roadmap (spec §4).
 *
 * Render once, read the structure off that page, cut the tiles from the same
 * page, write it all down, and stop at NEEDS_REVIEW. Publishing is always a
 * teacher's click, even when every count agrees (§4 step 9) — the point of
 * the review screen is that somebody has looked.
 *
 * Nothing here writes content. The labels, summaries and callouts are the
 * poster's own words (R-3); all this does is find where they are.
 */

export interface IngestResult {
  status: RoadmapStatus;
  nodes: number;
  callouts: number;
  regions: number;
  textLines: number;
  tiles: number;
  orphans: number;
  countsAgree: boolean;
  tookMs: number;
}

export async function ingestRoadmap(documentId: string): Promise<IngestResult> {
  const startedAt = Date.now();

  const document = await prisma.roadmapDocument.findUnique({
    where: {id: documentId},
    select: {
      id: true,
      kind: true,
      revision: true,
      htmlKey: true,
      streamId: true,
      chapterId: true,
      stream: {select: {code: true}},
      chapter: {select: {number: true}},
    },
  });
  if (!document) throw new Error(`No roadmap document ${documentId}`);
  if (!document.htmlKey) {
    throw new Error('This poster has no HTML source, which is what the structure is read from');
  }

  // Playwright opens a file, not a buffer, so the HTML comes out of storage
  // onto disk for the length of the job and no longer.
  const workDir = await mkdtemp(join(tmpdir(), 'roadmap-ingest-'));
  const htmlPath = join(workDir, 'poster.html');

  const browser = await chromium.launch();

  try {
    await writeFile(htmlPath, Buffer.from(await getObject(document.htmlKey)));

    const snapshot = await snapshotWith(browser, htmlPath);
    const tiles = await buildTiles(browser, htmlPath, document.id, document.revision);

    const extracted =
      document.kind === RoadmapKind.COMPLETE
        ? ingestComplete(snapshot, document.stream.code)
        : ingestChapter(snapshot, document.stream.code, document.chapter?.number ?? 0);

    await persist(document.id, snapshot, extracted, tiles);

    const tookMs = Date.now() - startedAt;

    await prisma.roadmapDocument.update({
      where: {id: document.id},
      data: {
        status: RoadmapStatus.NEEDS_REVIEW,
        width: snapshot.width,
        height: snapshot.height,
        imageWidth: tiles.imageWidth,
        imageHeight: tiles.imageHeight,
        tileScale: tiles.tileScale,
        dziPrefix: tiles.dziPrefix,
        thumbKey: tiles.thumbKey,
        minimapKey: tiles.minimapKey,
        creditsBox: (snapshot.creditsBox ?? {x: 0, y: 0, w: 0, h: 0}) as never,
        creditsText: snapshot.creditsText,
        declaredCounts: (extracted.declaredCounts ?? null) as never,
        foundCounts: extracted.foundCounts as never,
        extractionLog: {
          tookMs,
          tiles: tiles.tileCount,
          tileBytes: tiles.bytes,
          orphans: extracted.orphans,
          countsAgree: extracted.countsAgree,
          // Said plainly so the review banner can repeat it rather than
          // inventing its own wording.
          warnings: warningsFor(extracted, snapshot),
        } as never,
      },
    });

    logger.info('roadmap.ingested', {
      documentId: document.id,
      kind: document.kind,
      nodes: extracted.nodes.length,
      orphans: extracted.orphans.length,
      countsAgree: extracted.countsAgree,
      tookMs,
    });

    return {
      status: RoadmapStatus.NEEDS_REVIEW,
      nodes: extracted.nodes.length,
      callouts: extracted.callouts.length,
      regions: extracted.regions.length,
      textLines: snapshot.lines.length,
      tiles: tiles.tileCount,
      orphans: extracted.orphans.length,
      countsAgree: extracted.countsAgree,
      tookMs,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    await prisma.roadmapDocument
      .update({
        where: {id: documentId},
        data: {
          status: RoadmapStatus.FAILED,
          extractionLog: {failedAt: new Date().toISOString(), error: message} as never,
        },
      })
      .catch(() => undefined);

    logger.error('roadmap.ingest_failed', {documentId, error: message});
    throw error;
  } finally {
    await browser.close().catch(() => undefined);
    await rm(workDir, {recursive: true, force: true}).catch(() => undefined);
  }
}

/** One shape for both kinds, so `persist` does not care which it got. */
interface Extracted {
  nodes: {
    key: string;
    parentKey: string | null;
    level: NodeLevel;
    label: string;
    sectionCode: string | null;
    summary: string | null;
    body: string[];
    box: Box;
    order: number;
    side: string | null;
    confidence: number;
  }[];
  callouts: {nodeKey: string | null; kind: string; text: string; box: Box}[];
  regions: {kind: string; label: string | null; box: Box}[];
  declaredCounts: unknown;
  foundCounts: unknown;
  countsAgree: boolean;
  orphans: string[];
}

const COMPLETE_LEVEL: Record<string, NodeLevel> = {
  CHAPTER: NodeLevel.CHAPTER,
  SECTION: NodeLevel.SECTION,
  GROUP: NodeLevel.GROUP,
  LEAF: NodeLevel.LEAF,
};

const CHAPTER_LEVEL: Record<string, NodeLevel> = {
  SECTION: NodeLevel.SECTION,
  TOPIC: NodeLevel.TOPIC,
  SUBNODE: NodeLevel.SUBNODE,
};

function ingestComplete(snapshot: PosterSnapshot, streamCode: string): Extracted {
  const result: CompleteResult = extractComplete(snapshot);
  const keys = keyComplete(result, streamCode);
  const byIndex = new Map(result.nodes.map((node) => [node.index, node]));

  const nodes = result.nodes
    .filter((node) => COMPLETE_LEVEL[node.level] && keys.has(node.index))
    .map((node, order) => ({
      key: keys.get(node.index)!,
      parentKey: node.parent === null ? null : (keys.get(node.parent) ?? null),
      level: COMPLETE_LEVEL[node.level]!,
      label: node.label,
      sectionCode: node.sectionCode,
      summary: null,
      body: node.lines.slice(1),
      box: node.box,
      order,
      side: node.side,
      // A connector is a fact; the span rule is a good guess (D-76).
      confidence: node.via === 'connector' ? 1 : node.via === 'root' ? 1 : 0.6,
    }));

  return {
    nodes,
    callouts: [],
    regions: [],
    declaredCounts: null,
    foundCounts: result.counts,
    countsAgree: true,
    orphans: result.orphans.map((index) => byIndex.get(index)?.label ?? String(index)),
  };
}

function ingestChapter(
  snapshot: PosterSnapshot,
  streamCode: string,
  chapterNumber: number,
): Extracted {
  const result: ChapterResult = extractChapter(snapshot);
  const keys = keyChapter(result, streamCode, chapterNumber);
  const byIndex = new Map(result.nodes.map((node) => [node.index, node]));

  const nodes = result.nodes
    .filter((node) => keys.has(node.index))
    .map((node, order) => ({
      key: keys.get(node.index)!,
      parentKey: node.parent === null ? null : (keys.get(node.parent) ?? null),
      level: CHAPTER_LEVEL[node.level]!,
      label: node.label,
      sectionCode: node.sectionCode,
      summary: node.summary,
      body: node.body,
      box: node.box,
      order,
      side: null,
      confidence: node.via === 'connector' ? 1 : node.via === 'root' ? 1 : 0.6,
    }));

  return {
    nodes,
    callouts: result.callouts.map((callout) => ({
      nodeKey: keys.get(callout.nodeIndex) ?? null,
      kind: callout.kind,
      text: callout.text,
      box: callout.box,
    })),
    regions: result.regions.map((region) => ({
      kind: region.kind,
      label: region.label || null,
      box: region.box,
    })),
    declaredCounts: result.declaredCounts,
    foundCounts: result.foundCounts,
    countsAgree: result.countsAgree,
    orphans: result.orphans.map((index) => byIndex.get(index)?.label ?? String(index)),
  };
}

/**
 * Writes the structure down, replacing whatever the last attempt left.
 *
 * Nodes go in parent-first so a child always has a row to point at, and the
 * whole thing is one transaction: a half-written roadmap on the review
 * screen would be worse than one that plainly failed.
 */
async function persist(
  documentId: string,
  snapshot: PosterSnapshot,
  extracted: Extracted,
  tiles: {dziPrefix: string},
): Promise<void> {
  void tiles;

  await prisma.$transaction(async (tx) => {
    await tx.roadmapTextLine.deleteMany({where: {documentId}});
    await tx.roadmapCallout.deleteMany({where: {documentId}});
    await tx.roadmapRegion.deleteMany({where: {documentId}});
    await tx.roadmapNode.deleteMany({where: {documentId}});

    const idByKey = new Map<string, string>();

    // Shallowest first, so every parent exists before its children.
    const ordered = [...extracted.nodes].sort(
      (a, b) => a.key.split('/').length - b.key.split('/').length || a.order - b.order,
    );

    for (const node of ordered) {
      const created = await tx.roadmapNode.create({
        data: {
          documentId,
          key: node.key,
          parentId: node.parentKey ? (idByKey.get(node.parentKey) ?? null) : null,
          level: node.level,
          label: node.label,
          sectionCode: node.sectionCode,
          summary: node.summary,
          body: node.body,
          box: node.box as never,
          order: node.order,
          side: node.side,
          confidence: node.confidence,
        },
        select: {id: true},
      });
      idByKey.set(node.key, created.id);
    }

    if (extracted.callouts.length > 0) {
      await tx.roadmapCallout.createMany({
        data: extracted.callouts.map((callout) => ({
          documentId,
          nodeId: callout.nodeKey ? (idByKey.get(callout.nodeKey) ?? null) : null,
          kind: callout.kind as never,
          text: callout.text,
          box: callout.box as never,
        })),
      });
    }

    if (extracted.regions.length > 0) {
      await tx.roadmapRegion.createMany({
        data: extracted.regions.map((region) => ({
          documentId,
          kind: region.kind as never,
          label: region.label,
          box: region.box as never,
        })),
      });
    }

    // Every printed line, each tied to the node whose card contains it, so a
    // search result can fly to the exact line rather than the whole card.
    const nodeBoxes = ordered.map((node) => ({key: node.key, box: node.box}));
    await tx.roadmapTextLine.createMany({
      data: snapshot.lines.map((line) => ({
        documentId,
        nodeId: idByKey.get(smallestContaining(nodeBoxes, line.box) ?? '') ?? null,
        text: line.text,
        box: line.box as never,
      })),
    });
  });
}

/** The tightest node box around a line — its own card, not its grandparent's. */
function smallestContaining(nodes: readonly {key: string; box: Box}[], line: Box): string | null {
  let best: string | null = null;
  let bestArea = Infinity;

  for (const node of nodes) {
    const box = node.box;
    const inside =
      line.x >= box.x - 2 &&
      line.y >= box.y - 2 &&
      line.x + line.w <= box.x + box.w + 2 &&
      line.y + line.h <= box.y + box.h + 2;
    if (!inside) continue;

    const area = box.w * box.h;
    if (area < bestArea) {
      best = node.key;
      bestArea = area;
    }
  }

  return best;
}

function warningsFor(extracted: Extracted, snapshot: PosterSnapshot): string[] {
  const warnings: string[] = [];

  if (!extracted.countsAgree) {
    warnings.push(
      `The poster's header and what we found disagree: ${JSON.stringify(
        extracted.declaredCounts,
      )} against ${JSON.stringify(extracted.foundCounts)}.`,
    );
  }
  for (const orphan of extracted.orphans) {
    warnings.push(`"${orphan}" has no connector to a parent — give it one in review.`);
  }
  if (!snapshot.creditsBox) {
    warnings.push('The creators’ credits were not found on this poster.');
  }

  return warnings;
}
