import {db} from './auth';

/**
 * A paper's items, wherever they live: rows for a shared paper, the JSON
 * `itemList` for a generated one (D-117).
 */
export interface Item {
  section: string;
  position: number;
  questionId: string;
  orGroup: number | null;
}

export async function itemsOf(paperId: string): Promise<Item[]> {
  const paper = await db().paper.findUniqueOrThrow({
    where: {id: paperId},
    select: {
      itemList: true,
      items: {select: {section: true, position: true, questionId: true, orGroup: true}},
    },
  });
  if (Array.isArray(paper.itemList)) {
    return (paper.itemList as {s: string; p: number; q: string; o?: number}[]).map((item) => ({
      section: item.s,
      position: item.p,
      questionId: item.q,
      orGroup: item.o ?? null,
    }));
  }
  return paper.items;
}

/** A generated Science full mock's stream and items, to build a fixture paper from. */
export async function aScienceFullMock(): Promise<{streamId: string; items: Item[]}> {
  const paper = await db().paper.findFirstOrThrow({
    where: {
      kind: 'FULL_MOCK',
      stream: {code: 'SCI'},
      OR: [{items: {some: {}}}, {itemList: {not: {equals: null}}}],
    },
    orderBy: {createdAt: 'desc'},
    select: {id: true, streamId: true},
  });
  const items = await itemsOf(paper.id);
  if (items.length === 0) throw new Error('the newest Science full mock has no items');
  return {streamId: paper.streamId, items};
}
