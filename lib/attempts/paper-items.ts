import {type Prisma} from '@prisma/client';
import type {SectionCode} from '../engine/blueprint';
import type {PaperItemRef} from '../engine/view';
import {prisma} from '../prisma';

/**
 * A generated paper's question list, as one JSON value (D-117).
 *
 * A full mock drawn for one student is ~57 `PaperItem` rows that nobody but
 * that student's attempt ever reads, and at ~308 bytes a row with its
 * indexes they were the largest line in a year's database (D-116). So a
 * paper with an owner (`forUserId`) keeps its items in `Paper.itemList` as
 * `[{s, p, q, o?}]` and writes no rows. Shared papers — live, model, PYQ,
 * series — keep their rows: several attempts and the live-exam tools query
 * them by question.
 *
 * Readers go through `itemsOfPaper` / `itemsOfPapers`, which return the same
 * `PaperItemRef[]` from either place, ordered by section then position.
 */

interface PackedItem {
  s: string;
  p: number;
  q: string;
  o?: number;
}

export function packItems(items: readonly PaperItemRef[]): Prisma.InputJsonValue {
  return items.map((item) => ({
    s: item.section,
    p: item.position,
    q: item.questionId,
    ...(item.orGroup === null ? {} : {o: item.orGroup}),
  }));
}

export function readItemList(value: Prisma.JsonValue | null | undefined): PaperItemRef[] | null {
  if (!Array.isArray(value)) return null;
  return sortItems(
    (value as unknown as PackedItem[]).map((item) => ({
      section: item.s as SectionCode,
      position: item.p,
      questionId: item.q,
      orGroup: item.o ?? null,
    })),
  );
}

function sortItems(items: PaperItemRef[]): PaperItemRef[] {
  return items.sort((a, b) =>
    a.section === b.section ? a.position - b.position : a.section.localeCompare(b.section),
  );
}

/** One paper's items, packed or as rows. */
export async function itemsOfPaper(paper: {
  id: string;
  itemList?: Prisma.JsonValue | null;
}): Promise<PaperItemRef[]> {
  const packed = readItemList(
    paper.itemList !== undefined
      ? paper.itemList
      : (await prisma.paper.findUnique({where: {id: paper.id}, select: {itemList: true}}))
          ?.itemList,
  );
  if (packed) return packed;
  const rows = await prisma.paperItem.findMany({
    where: {paperId: paper.id},
    select: {section: true, position: true, questionId: true, orGroup: true},
  });
  return sortItems(rows.map((row) => ({...row, section: row.section as SectionCode})));
}

/** Many papers' items, in two queries. */
export async function itemsOfPapers(paperIds: readonly string[]): Promise<Map<string, PaperItemRef[]>> {
  const ids = [...new Set(paperIds)];
  const out = new Map<string, PaperItemRef[]>();
  if (ids.length === 0) return out;
  const papers = await prisma.paper.findMany({
    where: {id: {in: ids}},
    select: {id: true, itemList: true},
  });
  const unpacked: string[] = [];
  for (const paper of papers) {
    const packed = readItemList(paper.itemList);
    if (packed) out.set(paper.id, packed);
    else unpacked.push(paper.id);
  }
  if (unpacked.length > 0) {
    const rows = await prisma.paperItem.findMany({
      where: {paperId: {in: unpacked}},
      select: {paperId: true, section: true, position: true, questionId: true, orGroup: true},
    });
    for (const id of unpacked) out.set(id, []);
    for (const row of rows) {
      out.get(row.paperId)!.push({
        section: row.section as SectionCode,
        position: row.position,
        questionId: row.questionId,
        orGroup: row.orGroup,
      });
    }
    for (const id of unpacked) sortItems(out.get(id)!);
  }
  return out;
}

/** Papers containing a question, packed or not — for a Prisma `where`. */
export function paperHasQuestion(questionId: string): Prisma.PaperWhereInput {
  return {
    OR: [
      {items: {some: {questionId}}},
      {itemList: {array_contains: [{q: questionId}]}},
    ],
  };
}
