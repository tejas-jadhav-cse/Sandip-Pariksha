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

/**
 * A generated Science mock test's stream and items, to build a fixture paper
 * from. On a fresh database nobody has drawn one yet, so the board paper's
 * shape is taken straight from the published bank instead — the specs that
 * use this only need a full set of items, not a particular draw.
 */
export async function aScienceFullMock(): Promise<{streamId: string; items: Item[]}> {
  const paper = await db().paper.findFirst({
    where: {
      kind: 'FULL_MOCK',
      stream: {code: 'SCI'},
      OR: [{items: {some: {}}}, {itemList: {not: {equals: null}}}],
    },
    orderBy: {createdAt: 'desc'},
    select: {id: true, streamId: true},
  });
  if (paper) {
    const items = await itemsOf(paper.id);
    if (items.length > 0) return {streamId: paper.streamId, items};
  }
  return fromTheBank();
}

const SHAPE = [
  {section: 'Q1', type: 'FIB', count: 10},
  {section: 'Q2', type: 'TF', count: 10},
  {section: 'Q3', type: 'MCQ1', count: 10},
  {section: 'Q4', type: 'MCQ2', count: 10},
  {section: 'Q5', type: 'MCQ3', count: 2},
  {section: 'Q6', type: 'MATCH', count: 4},
  {section: 'Q7', type: 'SHORT', count: 8},
  {section: 'Q8A', type: 'CODE', count: 2, language: 'HTML'},
  {section: 'Q8B', type: 'CODE', count: 2, language: 'JS'},
] as const;

async function fromTheBank(): Promise<{streamId: string; items: Item[]}> {
  const stream = await db().stream.findUniqueOrThrow({where: {code: 'SCI'}});
  const items: Item[] = [];
  for (const part of SHAPE) {
    const questions = await db().question.findMany({
      where: {
        status: 'PUBLISHED',
        type: part.type,
        concept: {topic: {chapter: {streamId: stream.id, version: {status: 'ACTIVE'}}}},
        ...('language' in part ? {codeLanguage: part.language} : {}),
      },
      orderBy: {id: 'asc'},
      take: part.count,
      select: {id: true},
    });
    questions.forEach((question, index) =>
      items.push({
        section: part.section,
        position: index + 1,
        questionId: question.id,
        orGroup: part.section === 'Q8A' ? 1 : part.section === 'Q8B' ? 2 : null,
      }),
    );
  }
  if (items.length === 0) throw new Error('the Science bank has no published questions');
  return {streamId: stream.id, items};
}
