import type {PaperKind} from '@prisma/client';
import type {QuestionFilters} from './pending';

/** Turns the checking queue's URL filters into the ones the queue takes (D-43). */
export function toFilters(query: {
  stream?: string;
  batch?: string;
  kind?: string;
  since?: string;
}): QuestionFilters {
  const days = Number(query.since);

  return {
    streamId: query.stream || undefined,
    batchId: query.batch || undefined,
    kind: (query.kind as PaperKind) || undefined,
    since:
      Number.isFinite(days) && days > 0
        ? new Date(Date.now() - days * 24 * 60 * 60 * 1000)
        : undefined,
  };
}
