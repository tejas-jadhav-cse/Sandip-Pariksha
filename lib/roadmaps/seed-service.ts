import {AUDIT, audit} from '../audit';
import {READABLE} from './readable';
import {prisma} from '../prisma';
import type {OutlineItem} from './outline';
import {
  type ExistingTopic,
  type SyllabusDiff,
  diffSyllabus,
  syllabusFromOutline,
} from './seed-syllabus';

/**
 * Seeding a chapter's syllabus from its roadmap (M10A §7A).
 *
 * Two steps on purpose, with the teacher in between: work out what would
 * change, show it, and only write when they say so. A chapter carries a
 * question bank and a year of student answers, so a re-upload that silently
 * rewrote it would be the most expensive kind of convenience.
 */

async function existingTopics(chapterId: string): Promise<ExistingTopic[]> {
  const topics = await prisma.topic.findMany({
    where: {chapterId},
    orderBy: {number: 'asc'},
    select: {
      number: true,
      name: true,
      concepts: {orderBy: {number: 'asc'}, select: {number: true, name: true}},
    },
  });
  return topics;
}

export interface SeedPlan {
  chapterId: string;
  chapterNumber: number;
  chapterName: string;
  diff: SyllabusDiff;
}

/** What seeding this chapter from its roadmap would do. */
export async function planSeed(chapterId: string): Promise<SeedPlan | null> {
  const chapter = await prisma.chapter.findUnique({
    where: {id: chapterId},
    select: {id: true, number: true, name: true, subjectId: true},
  });
  if (!chapter) return null;

  const asset = await prisma.roadmapAsset.findFirst({
    // By revision, not by status: a chapter whose last replacement failed
    // still has a published roadmap, and a syllabus can be read from it
    // (D-93). Filtering on the status skipped Chapter 6 entirely.
    where: {chapterId, subjectId: chapter.subjectId, ...READABLE},
    select: {outline: true},
  });
  if (!asset || !Array.isArray(asset.outline)) return null;

  const wanted = syllabusFromOutline(asset.outline as unknown as OutlineItem[], chapter.number);

  return {
    chapterId: chapter.id,
    chapterNumber: chapter.number,
    chapterName: chapter.name,
    diff: diffSyllabus(await existingTopics(chapterId), wanted),
  };
}

export interface SeedResult {
  topicsCreated: number;
  topicsRenamed: number;
  conceptsCreated: number;
  /** Concepts and topics the roadmap no longer lists, removed because nothing hung off them. */
  orphansRemoved: number;
  /** Ones it no longer lists that carry questions: kept, for a human to decide about. */
  orphansLeft: number;
}

/**
 * Writes the plan. Runs by itself every time a chapter's roadmap goes live
 * (D-123), so there is no syllabus screen to keep in step by hand.
 *
 * Adds and renames. What the new poster no longer lists is removed **only
 * when nothing hangs off it**: a concept with even one question keeps its
 * questions, its attempts and its place, and so does the topic holding it.
 * A drawing does not get to delete a year of marks.
 */
export async function applySeed(actorId: string, chapterId: string): Promise<SeedResult | null> {
  const plan = await planSeed(chapterId);
  if (!plan) return null;

  const chapter = await prisma.chapter.findUniqueOrThrow({
    where: {id: chapterId},
    select: {versionId: true, stream: {select: {code: true}}},
  });

  let topicsCreated = 0;
  let conceptsCreated = 0;

  for (const topic of plan.diff.topicsAdded) {
    const row = await prisma.topic.create({
      data: {
        versionId: chapter.versionId,
        chapterId,
        number: topic.number,
        name: topic.name,
      },
    });
    topicsCreated += 1;

    for (const concept of topic.concepts) {
      await prisma.concept.create({
        data: {
          versionId: chapter.versionId,
          topicId: row.id,
          number: concept.number,
          code: `${chapter.stream.code}-${concept.number}`,
          name: concept.name,
        },
      });
      conceptsCreated += 1;
    }
  }

  for (const renamed of plan.diff.topicsRenamed) {
    await prisma.topic.updateMany({
      where: {chapterId, number: renamed.number},
      data: {name: renamed.to},
    });
  }

  for (const group of plan.diff.conceptsAdded) {
    const topic = await prisma.topic.findFirst({
      where: {chapterId, number: group.topicNumber},
      select: {id: true, concepts: {select: {number: true}}},
    });
    if (!topic) continue;

    // Numbered **after** what the topic already holds.
    //
    // The plan numbers a topic's concepts 1..n as the poster lists them,
    // which is right for a new topic and wrong for one that already has
    // three: 2.1.1 is taken, the code clashes, and the concept is skipped
    // silently — so the same diff came back for ever, proposing concepts it
    // could never add. It did.
    let next = topic.concepts.reduce((highest, row) => {
      const tail = Number(row.number.split('.').pop());
      return Number.isFinite(tail) ? Math.max(highest, tail) : highest;
    }, 0);

    for (const concept of group.concepts) {
      next += 1;
      const number = `${group.topicNumber}.${next}`;
      // A code is unique within a syllabus version, and two chapters can
      // still collide. Skipping one keeps the rest of the seed rather than
      // failing the lot — but it is a backstop now, not the normal path.
      const code = `${chapter.stream.code}-${number}`;
      const clash = await prisma.concept.findUnique({
        where: {versionId_code: {versionId: chapter.versionId, code}},
        select: {id: true},
      });
      if (clash) continue;

      await prisma.concept.create({
        data: {
          versionId: chapter.versionId,
          topicId: topic.id,
          number,
          code,
          name: concept.name,
        },
      });
      conceptsCreated += 1;
    }
  }

  const pruned = await pruneUnused(chapterId, plan.diff);

  const result: SeedResult = {
    topicsCreated,
    topicsRenamed: plan.diff.topicsRenamed.length,
    conceptsCreated,
    orphansRemoved: pruned.removed,
    orphansLeft: pruned.kept,
  };

  await audit({
    actorId,
    action: AUDIT.roadmapSeededSyllabus,
    entity: 'Chapter',
    entityId: chapterId,
    after: {...result, chapter: plan.chapterNumber},
  });

  return result;
}

/**
 * Removes what the roadmap no longer lists, where nothing hangs off it.
 *
 * A concept goes only with no question tagged to it — not a draft, not an
 * archived one. A topic goes only once it holds no concept at all. Anything
 * kept is counted, so the audit entry says how much a teacher may want to
 * tidy by hand (rename or merge, from the Question bank's tag picker).
 */
async function pruneUnused(
  chapterId: string,
  diff: SyllabusDiff,
): Promise<{removed: number; kept: number}> {
  const orphanTopics = new Set(diff.topicsOrphaned.map((topic) => topic.number));
  const orphanConcepts = new Set(diff.conceptsOrphaned.map((concept) => concept.number));
  if (orphanTopics.size === 0 && orphanConcepts.size === 0) return {removed: 0, kept: 0};

  const topics = await prisma.topic.findMany({
    where: {chapterId},
    select: {
      id: true,
      number: true,
      concepts: {select: {id: true, number: true, _count: {select: {questions: true}}}},
    },
  });

  let removed = 0;
  let kept = 0;

  for (const topic of topics) {
    const wholeTopic = orphanTopics.has(topic.number);
    const going = topic.concepts.filter(
      (concept) => wholeTopic || orphanConcepts.has(concept.number),
    );
    const unused = going.filter((concept) => concept._count.questions === 0);
    kept += going.length - unused.length;

    if (unused.length > 0) {
      await prisma.concept.deleteMany({where: {id: {in: unused.map((concept) => concept.id)}}});
      removed += unused.length;
    }

    if (wholeTopic) {
      if (going.length === unused.length && topic.concepts.length === going.length) {
        await prisma.topic.delete({where: {id: topic.id}});
        removed += 1;
      } else {
        kept += 1;
      }
    }
  }

  return {removed, kept};
}
