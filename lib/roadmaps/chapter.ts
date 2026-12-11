import {type NodeStatus, RoadmapKind, RoadmapStatus} from '@prisma/client';
import {studentContext} from '../attempts/context';
import type {CurrentUser} from '../auth/current-user';
import {prisma} from '../prisma';
import {EMPTY_TOTALS, rollUp, type Totals} from './progress';
import {progressFor} from './student';

/**
 * The chapter roadmaps (M10A §7.2, §7.3).
 *
 * A chapter poster is the "one-shot": the same topics as the complete map,
 * but with the definitions, examples, exam tips and comparison tables
 * printed around them. It is read as the poster, with a hotspot over each
 * card, because the words and the diagrams are the point and re-drawing them
 * natively would be re-typing somebody else's work.
 *
 * Progress is shared with the complete map without anything extra: both are
 * keyed by the same slug path (R-4), so ticking "Picker input types" here
 * ticks it there.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ChapterCard {
  number: number;
  name: string;
  boardMarks: number;
  documentId: string | null;
  revision: number;
  counts: {branches?: number; topics?: number; subNodes?: number} | null;
  creditsText: string | null;
  totals: Totals;
  /** The section this student last touched, for "Continue". */
  continueKey: string | null;
  /** The first branch not yet finished, for a first visit. */
  firstUnfinishedKey: string | null;
  firstUnfinishedLabel: string | null;
}

export interface RevisionPlan {
  number: number;
  name: string;
  boardMarks: number;
  percent: number;
  /** The first section of that chapter they have not finished. */
  startKey: string | null;
  startLabel: string | null;
}

export interface ChapterIndex {
  streamName: string;
  /** Across the complete map, which is the whole syllabus. */
  overall: Totals;
  hasCompleteMap: boolean;
  chapters: ChapterCard[];
  plan: RevisionPlan | null;
}

export interface ChapterNodeView {
  key: string;
  parentKey: string | null;
  level: 'SECTION' | 'TOPIC' | 'SUBNODE';
  label: string;
  sectionCode: string | null;
  summary: string | null;
  body: string[];
  box: Box;
  /** The box a hotspot may actually cover — never the credits (R-1). */
  hotspot: Box | null;
  totals: Totals;
}

export interface ChapterCallout {
  id: string;
  kind: string;
  text: string;
  box: Box;
  nodeKey: string | null;
}

export interface ChapterRegion {
  id: string;
  kind: string;
  label: string | null;
  box: Box;
}

export interface ChapterRoadmap {
  chapterNumber: number;
  chapterName: string;
  chapterCode: string;
  boardMarks: number;
  documentId: string;
  revision: number;
  title: string;
  width: number;
  height: number;
  creditsBox: Box;
  creditsText: string | null;
  counts: {branches?: number; topics?: number; subNodes?: number} | null;
  nodes: ChapterNodeView[];
  callouts: ChapterCallout[];
  regions: ChapterRegion[];
  statuses: Record<string, NodeStatus>;
  totals: Totals;
}

/**
 * Trims a box so it cannot cover the creators' credits (R-1).
 *
 * Nothing may ever sit on top of that footer — not a hotspot, not a
 * highlight, not a toolbar. Where a card genuinely runs into it the card's
 * box is cut short rather than the credits being covered, and a box with
 * nothing left is dropped: a hotspot nobody can see is a smaller loss than a
 * credit nobody can read.
 */
export function clipFromCredits(box: Box, credits: Box): Box | null {
  const overlaps =
    box.x < credits.x + credits.w &&
    credits.x < box.x + box.w &&
    box.y < credits.y + credits.h &&
    credits.y < box.y + box.h;
  if (!overlaps) return box;

  // Above the credits if there is room there, below them otherwise.
  const above = credits.y - box.y;
  const below = box.y + box.h - (credits.y + credits.h);

  if (above >= below && above > 0) return {...box, h: above};
  if (below > 0) return {x: box.x, y: credits.y + credits.h, w: box.w, h: below};
  return null;
}

const CHAPTER_LEVELS = new Set(['SECTION', 'TOPIC', 'SUBNODE']);

/** Every chapter of the student's stream, published or not (§7.2). */
export async function chapterIndex(user: CurrentUser): Promise<ChapterIndex | null> {
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) return null;

  const [documents, statuses, lastTouched] = await Promise.all([
    prisma.roadmapDocument.findMany({
      where: {streamId: context.streamId, status: RoadmapStatus.LIVE},
      orderBy: {revision: 'desc'},
      select: {
        id: true,
        kind: true,
        chapterId: true,
        revision: true,
        foundCounts: true,
        creditsText: true,
        nodes: {
          orderBy: {order: 'asc'},
          select: {key: true, parentId: true, id: true, level: true, label: true},
        },
      },
    }),
    progressFor(user.id, context.streamId),
    prisma.nodeProgress.findMany({
      where: {studentId: user.id, streamId: context.streamId},
      orderBy: {updatedAt: 'desc'},
      take: 50,
      select: {key: true},
    }),
  ]);

  const statusMap = new Map(Object.entries(statuses));
  const complete = documents.find((document) => document.kind === RoadmapKind.COMPLETE) ?? null;
  const overall = complete ? rollUp(nodeTree(complete.nodes), statusMap).overall : EMPTY_TOTALS;

  const chapters: ChapterCard[] = context.chapters.map((chapter) => {
    const document =
      documents.find(
        (candidate) => candidate.kind === RoadmapKind.CHAPTER && candidate.chapterId === chapter.id,
      ) ?? null;

    const prefix = `${slugStream(context.streamCode)}/ch${chapter.number}`;
    // With no chapter poster of its own, the chapter's share of the complete
    // map still says how far through it the student is.
    const rows = document
      ? document.nodes
      : (complete?.nodes ?? []).filter((node) => node.key.startsWith(`${prefix}/`));
    const rolled = rollUp(nodeTree(rows), statusMap);

    // The first branch they have not finished — where "Continue" should land
    // when there is nothing more specific to go back to.
    const firstUnfinished = rows.find(
      (node) =>
        (node.level === 'SECTION' || node.level === 'CHAPTER') &&
        (rolled.byKey.get(node.key)?.percent ?? 0) < 100,
    );

    return {
      number: chapter.number,
      name: chapter.name,
      boardMarks: chapter.boardMarks,
      documentId: document?.id ?? null,
      revision: document?.revision ?? 0,
      counts: (document?.foundCounts ?? null) as ChapterCard['counts'],
      creditsText: document?.creditsText ?? null,
      totals: rolled.overall,
      continueKey: lastTouched.find((row) => row.key.startsWith(`${prefix}/`))?.key ?? null,
      firstUnfinishedKey: firstUnfinished?.key ?? null,
      firstUnfinishedLabel: firstUnfinished
        ? [firstUnfinished.label].filter(Boolean).join(' ')
        : null,
    };
  });

  return {
    streamName: context.streamName,
    overall,
    hasCompleteMap: Boolean(complete),
    chapters,
    plan: planRevision(chapters),
  };
}

/**
 * Which chapter to revise next (§9).
 *
 * `marks × (1 − done)`: the chapter that stands to cost the most in the
 * paper, not simply the one least finished. Ten marks untouched beats twenty
 * marks nearly done, and the card says which of the two it picked and why.
 */
export function planRevision(chapters: readonly ChapterCard[]): RevisionPlan | null {
  const scored = chapters
    .filter((chapter) => chapter.totals.leaves > 0 && chapter.totals.percent < 100)
    .map((chapter) => ({
      chapter,
      score: chapter.boardMarks * (1 - chapter.totals.percent / 100),
    }))
    .sort((a, b) => b.score - a.score || a.chapter.totals.percent - b.chapter.totals.percent);

  const top = scored[0];
  if (!top) return null;

  return {
    number: top.chapter.number,
    name: top.chapter.name,
    boardMarks: top.chapter.boardMarks,
    percent: top.chapter.totals.percent,
    startKey: top.chapter.firstUnfinishedKey,
    startLabel: top.chapter.firstUnfinishedLabel,
  };
}

/** One chapter's poster, with everything printed on it (§7.3). */
export async function chapterRoadmap(
  user: CurrentUser,
  chapterNumber: number,
): Promise<ChapterRoadmap | null> {
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) return null;

  const chapter = context.chapters.find((candidate) => candidate.number === chapterNumber);
  if (!chapter) return null;

  const document = await prisma.roadmapDocument.findFirst({
    where: {
      streamId: context.streamId,
      kind: RoadmapKind.CHAPTER,
      chapterId: chapter.id,
      status: RoadmapStatus.LIVE,
    },
    orderBy: {revision: 'desc'},
    select: {
      id: true,
      revision: true,
      title: true,
      width: true,
      height: true,
      creditsBox: true,
      creditsText: true,
      foundCounts: true,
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
          box: true,
        },
      },
      callouts: {select: {id: true, kind: true, text: true, box: true, nodeId: true}},
      regions: {
        where: {kind: {not: 'CREDITS'}},
        select: {id: true, kind: true, label: true, box: true},
      },
    },
  });
  if (!document) return null;

  const statuses = await progressFor(user.id, context.streamId);
  const keyById = new Map(document.nodes.map((node) => [node.id, node.key]));
  const credits = document.creditsBox as unknown as Box;

  const flat = document.nodes.filter((node) => CHAPTER_LEVELS.has(node.level));
  const {byKey, overall} = rollUp(
    flat.map((node) => ({
      key: node.key,
      parentKey: node.parentId ? (keyById.get(node.parentId) ?? null) : null,
    })),
    new Map(Object.entries(statuses)),
  );

  const nodes: ChapterNodeView[] = flat.map((node) => {
    const box = node.box as unknown as Box;
    return {
      key: node.key,
      parentKey: node.parentId ? (keyById.get(node.parentId) ?? null) : null,
      level: node.level as ChapterNodeView['level'],
      label: node.label,
      sectionCode: node.sectionCode,
      summary: node.summary,
      body: node.body,
      box,
      hotspot: clipFromCredits(box, credits),
      totals: byKey.get(node.key) ?? EMPTY_TOTALS,
    };
  });

  return {
    chapterNumber: chapter.number,
    chapterName: chapter.name,
    chapterCode: chapter.code,
    boardMarks: chapter.boardMarks,
    documentId: document.id,
    revision: document.revision,
    title: document.title,
    width: document.width,
    height: document.height,
    creditsBox: credits,
    creditsText: document.creditsText,
    counts: (document.foundCounts ?? null) as ChapterRoadmap['counts'],
    nodes,
    callouts: document.callouts.map((callout) => ({
      id: callout.id,
      kind: callout.kind,
      text: callout.text,
      box: callout.box as unknown as Box,
      nodeKey: callout.nodeId ? (keyById.get(callout.nodeId) ?? null) : null,
    })),
    regions: document.regions.map((region) => ({
      id: region.id,
      kind: region.kind,
      label: region.label,
      box: region.box as unknown as Box,
    })),
    statuses,
    totals: overall,
  };
}

/** Node rows as the roll-up wants them: keys and parent keys. */
function nodeTree(
  rows: readonly {id: string; key: string; parentId: string | null}[],
): {key: string; parentKey: string | null}[] {
  const keyById = new Map(rows.map((row) => [row.id, row.key]));
  return rows.map((row) => ({
    key: row.key,
    parentKey: row.parentId ? (keyById.get(row.parentId) ?? null) : null,
  }));
}

/** The same lowercase stream segment the keys are built with. */
function slugStream(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}
