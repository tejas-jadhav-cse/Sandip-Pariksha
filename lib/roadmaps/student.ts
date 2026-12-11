import {ContentSlot, type NodeStatus, PubStatus, RoadmapKind, RoadmapStatus} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import {logger} from '../logger';
import {prisma} from '../prisma';
import {getRedis} from '../redis';
import {studentContext} from '../attempts/context';
import {type Layout, type LayoutNode, layoutComplete} from './layout';
import {EMPTY_TOTALS, rollUp, type Totals} from './progress';

/**
 * The student's Syllabus Roadmap (M10A §7.1).
 *
 * Everything the page needs in one shape: the extracted tree, where to draw
 * it, how far through it this student is, and which chapters have a poster of
 * their own. It is assembled on the server because the alternative — handing
 * the browser raw rows and letting it decide — is how an unpublished draft
 * eventually reaches a student.
 */

export type RoadmapLevel = 'CHAPTER' | 'SECTION' | 'GROUP' | 'LEAF';

export interface RoadmapNodeView {
  key: string;
  parentKey: string | null;
  level: RoadmapLevel;
  label: string;
  sectionCode: string | null;
  /** The line the poster prints under the title. Never written by us (R-3). */
  summary: string | null;
  body: string[];
  /** Which chapter this node lives under, for the chapter-poster deep link. */
  chapterNumber: number | null;
  totals: Totals;
}

export interface ChapterStripItem {
  key: string;
  number: number;
  name: string;
  boardMarks: number;
  totals: Totals;
  /** True when that chapter's own poster is published (R6 links to it). */
  hasPoster: boolean;
}

export interface TeacherFile {
  id: string;
  title: string;
  slot: ContentSlot;
}

export interface RoadmapView {
  streamName: string;
  streamCode: string;
  documentId: string;
  revision: number;
  title: string;
  /** The poster's own coordinate space, for the Original tab's viewer. */
  width: number;
  height: number;
  creditsText: string | null;
  overall: Totals;
  nodes: RoadmapNodeView[];
  layout: Layout;
  chapters: ChapterStripItem[];
  statuses: Record<string, NodeStatus>;
  /** M4's published chapter PDFs, kept reachable now that `/s/syllabus` is gone. */
  teacherFiles: {number: number; name: string; items: TeacherFile[]}[];
}

const COMPLETE_LEVELS: RoadmapLevel[] = ['CHAPTER', 'SECTION', 'GROUP', 'LEAF'];

/** The published complete-syllabus roadmap for this student's stream, or null. */
export async function studentRoadmap(user: CurrentUser): Promise<RoadmapView | null> {
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) return null;

  const document = await prisma.roadmapDocument.findFirst({
    where: {
      streamId: context.streamId,
      kind: RoadmapKind.COMPLETE,
      status: RoadmapStatus.LIVE,
    },
    orderBy: {revision: 'desc'},
    select: {
      id: true,
      revision: true,
      title: true,
      width: true,
      height: true,
      creditsText: true,
      nodes: {
        orderBy: {order: 'asc'},
        select: {
          id: true,
          key: true,
          parentId: true,
          level: true,
          label: true,
          sectionCode: true,
          summary: true,
          body: true,
          side: true,
          box: true,
        },
      },
    },
  });
  if (!document) return null;

  const [statuses, chapterPosters, teacherFiles] = await Promise.all([
    progressFor(user.id, context.streamId),
    prisma.roadmapDocument.findMany({
      where: {
        streamId: context.streamId,
        kind: RoadmapKind.CHAPTER,
        status: RoadmapStatus.LIVE,
      },
      select: {chapterId: true},
    }),
    prisma.contentItem.findMany({
      where: {
        status: PubStatus.PUBLISHED,
        chapterId: {in: context.chapters.map((chapter) => chapter.id)},
        slot: {
          in: [
            ContentSlot.CHAPTER_MINDMAP,
            ContentSlot.CHAPTER_NOTES,
            ContentSlot.CHAPTER_PRACTICAL,
          ],
        },
      },
      orderBy: {createdAt: 'desc'},
      select: {id: true, title: true, slot: true, chapterId: true},
    }),
  ]);

  const keyById = new Map(document.nodes.map((node) => [node.id, node.key]));
  const flat = readingOrder(
    document.nodes
      .filter((node) => COMPLETE_LEVELS.includes(node.level as RoadmapLevel))
      .map((node) => ({
        ...node,
        level: node.level as RoadmapLevel,
        parentKey: node.parentId ? (keyById.get(node.parentId) ?? null) : null,
        box: node.box as {x: number; y: number; w: number; h: number},
      })),
  );

  const {byKey, overall} = rollUp(flat, new Map(Object.entries(statuses)));

  const layout = layoutComplete(
    flat.map((node): LayoutNode => ({
      key: node.key,
      parentKey: node.parentKey,
      level: node.level,
      label: node.sectionCode ? labelWithCode(node.sectionCode, node.label) : node.label,
      side: node.side === 'L' || node.side === 'R' ? node.side : null,
      order: node.order,
    })),
  );

  const nodes: RoadmapNodeView[] = flat.map((node) => ({
    key: node.key,
    parentKey: node.parentKey,
    level: node.level,
    label: node.label,
    sectionCode: node.sectionCode,
    summary: node.summary,
    body: node.body,
    chapterNumber: chapterNumberOf(node.key),
    totals: byKey.get(node.key) ?? EMPTY_TOTALS,
  }));

  const withPoster = new Set(
    chapterPosters.map((poster) => poster.chapterId).filter((id): id is string => Boolean(id)),
  );
  const chapterKey = new Map(
    flat
      .filter((node) => node.level === 'CHAPTER')
      .map((node) => [chapterNumberOf(node.key), node.key] as const),
  );

  const chapters: ChapterStripItem[] = context.chapters.map((chapter) => {
    const key = chapterKey.get(chapter.number) ?? '';
    return {
      key,
      number: chapter.number,
      name: chapter.name,
      boardMarks: chapter.boardMarks,
      totals: byKey.get(key) ?? EMPTY_TOTALS,
      hasPoster: withPoster.has(chapter.id),
    };
  });

  return {
    streamName: context.streamName,
    streamCode: context.streamCode,
    documentId: document.id,
    revision: document.revision,
    title: document.title,
    width: document.width,
    height: document.height,
    creditsText: document.creditsText,
    overall,
    nodes,
    layout,
    chapters,
    statuses,
    teacherFiles: context.chapters
      .map((chapter) => ({
        number: chapter.number,
        name: chapter.name,
        items: teacherFiles
          .filter((item) => item.chapterId === chapter.id)
          .map(({id, title, slot}) => ({id, title, slot})),
      }))
      .filter((chapter) => chapter.items.length > 0),
  };
}

/**
 * The order a person reads the poster in.
 *
 * The rows come back in the order the extractor met the cards, which on a
 * design-canvas export is the order they were drawn in — so 1.2 can precede
 * 1.1. That is fine for a database and wrong for an outline, a Prev/Next
 * walk and the order branches stack in on the map, which all need the
 * poster's own order: each branch under its parent, top to bottom, then left
 * to right.
 */
function readingOrder<
  T extends {key: string; parentKey: string | null; box: {x: number; y: number}},
>(nodes: readonly T[]): (T & {order: number})[] {
  const children = new Map<string, T[]>();
  const roots: T[] = [];
  const known = new Set(nodes.map((node) => node.key));

  for (const node of nodes) {
    if (node.parentKey && known.has(node.parentKey)) {
      const list = children.get(node.parentKey) ?? [];
      list.push(node);
      children.set(node.parentKey, list);
    } else {
      roots.push(node);
    }
  }

  const byPosition = (a: T, b: T) => a.box.y - b.box.y || a.box.x - b.box.x;
  for (const list of children.values()) list.sort(byPosition);
  // Chapters go in chapter order, which the key already carries; a node that
  // is not a chapter falls back to where it sits on the poster.
  roots.sort(
    (a, b) => (chapterNumberOf(a.key) ?? 99) - (chapterNumberOf(b.key) ?? 99) || byPosition(a, b),
  );

  const ordered: (T & {order: number})[] = [];
  const seen = new Set<string>();

  const walk = (node: T) => {
    if (seen.has(node.key)) return;
    seen.add(node.key);
    ordered.push({...node, order: ordered.length});
    for (const child of children.get(node.key) ?? []) walk(child);
  };

  for (const root of roots) walk(root);
  return ordered;
}

/** "1.2" + "Forms in HTML5" → "1.2 Forms in HTML5", without doubling the code. */
function labelWithCode(code: string, label: string): string {
  return label.startsWith(code) ? label : `${code} ${label}`;
}

/** `sci/ch3/...` → 3. */
export function chapterNumberOf(key: string): number | null {
  const match = key.match(/^[^/]+\/ch(\d+)(?:\/|$)/);
  return match ? Number(match[1]) : null;
}

const PROGRESS_TTL_SECONDS = 60;

function progressCacheKey(userId: string, streamId: string): string {
  return `roadmap:progress:${userId}:${streamId}`;
}

/**
 * This student's ticks, cached for a minute.
 *
 * The rows are small and indexed, so the cache is not about the database —
 * it is about the map being redrawn on every navigation within the roadmap
 * screens. The write path deletes the key, so a tick is never stale by more
 * than the click that set it.
 */
export async function progressFor(
  userId: string,
  streamId: string,
): Promise<Record<string, NodeStatus>> {
  const cacheKey = progressCacheKey(userId, streamId);

  try {
    const cached = await getRedis().get(cacheKey);
    if (cached) return JSON.parse(cached) as Record<string, NodeStatus>;
  } catch (error) {
    logger.warn('roadmap.progress_cache_read_failed', {error: String(error)});
  }

  const rows = await prisma.nodeProgress.findMany({
    where: {studentId: userId, streamId},
    select: {key: true, status: true},
  });
  const map = Object.fromEntries(rows.map((row) => [row.key, row.status]));

  try {
    await getRedis().set(cacheKey, JSON.stringify(map), 'EX', PROGRESS_TTL_SECONDS);
  } catch (error) {
    logger.warn('roadmap.progress_cache_write_failed', {error: String(error)});
  }

  return map;
}

export async function invalidateProgress(userId: string, streamId: string): Promise<void> {
  try {
    await getRedis().del(progressCacheKey(userId, streamId));
  } catch (error) {
    logger.warn('roadmap.progress_cache_clear_failed', {error: String(error)});
  }
}

/**
 * Sets or clears one node's status.
 *
 * Idempotent, and keyed by the slug path rather than a node id (R-4), so a
 * re-uploaded poster keeps every tick. The key is checked against the
 * student's own stream before anything is written: the key is a string from
 * the browser, and a string from the browser is never a permission.
 */
export async function setNodeStatus(
  user: CurrentUser,
  key: string,
  status: NodeStatus | null,
): Promise<{ok: true} | {ok: false; message: string}> {
  const context = await studentContext(user);
  if (!context) return {ok: false, message: 'No syllabus for this account'};

  const known = await prisma.roadmapNode.findFirst({
    where: {
      key,
      document: {streamId: context.streamId, status: RoadmapStatus.LIVE},
    },
    select: {id: true},
  });
  if (!known) return {ok: false, message: 'That topic is not in your roadmap'};

  if (status === null) {
    await prisma.nodeProgress.deleteMany({where: {studentId: user.id, key}});
  } else {
    await prisma.nodeProgress.upsert({
      where: {studentId_key: {studentId: user.id, key}},
      create: {studentId: user.id, streamId: context.streamId, key, status},
      update: {status, streamId: context.streamId},
    });
  }

  await invalidateProgress(user.id, context.streamId);
  return {ok: true};
}
