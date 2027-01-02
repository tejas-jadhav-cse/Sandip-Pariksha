/**
 * Shared papers made from the question bank: the rules, with no database.
 *
 * `settings.built` marks a paper whose questions were drawn from the bank —
 * by the generator (`./generate`), or by the paper builder it replaced
 * (D-171) — as opposed to one uploaded with questions of its own.
 */
import type {Blueprint} from '../engine/blueprint';
import {DIFFICULTIES, type DifficultyCounts, type DifficultyMix, isMix} from '../engine/difficulty';
import {type SectionCounts, type ShortCell, fullPaperCells} from '../engine/paper';

/** MODEL is a practice paper students open under Tests; LIVE is for the hall. */
export type SharedKind = 'MODEL' | 'LIVE';

/** How a generated paper was asked for, and what it came to. */
export interface GeneratedFrom {
  chapterCodes: string[];
  /** Questions asked for of each type; null is the board's pattern. */
  counts: SectionCounts | null;
  mix: DifficultyMix | null;
  difficulty: DifficultyCounts;
}

export interface BuiltSettings {
  examScreen: true;
  instantFeedback: false;
  integrity: boolean;
  built: true;
  /** How many Q7 answers this paper counts, when it is not the blueprint's. */
  shortAttempt?: number;
  generated: GeneratedFrom;
}

export function builtSettings(
  kind: SharedKind,
  generated: GeneratedFrom,
  shortAttempt: number | null = null,
): BuiltSettings {
  // Anti-cheating is for the hall; a practice paper is sat at home (D-112).
  return {
    examScreen: true,
    instantFeedback: false,
    integrity: kind === 'LIVE',
    built: true,
    ...(shortAttempt ? {shortAttempt} : {}),
    generated,
  };
}

export function isBuiltPaper(settings: unknown): boolean {
  return ((settings ?? {}) as {built?: unknown}).built === true;
}

/** What the paper was generated from, or null for an uploaded or hand-built one. */
export function generatedFrom(settings: unknown): GeneratedFrom | null {
  const raw = ((settings ?? {}) as {generated?: Partial<GeneratedFrom>}).generated;
  if (
    !raw?.difficulty ||
    !DIFFICULTIES.every((level) => Number.isInteger(raw.difficulty![level]))
  ) {
    return null;
  }
  return {
    chapterCodes: raw.chapterCodes ?? [],
    counts: raw.counts ?? null,
    mix: isMix(raw.mix) ? raw.mix : null,
    difficulty: raw.difficulty,
  };
}

/** How many Q7 answers a paper counts: its own number, else the blueprint's. */
export function shortAttemptIn(settings: unknown, fallback: number): number {
  const own = ((settings ?? {}) as {shortAttempt?: unknown}).shortAttempt;
  return typeof own === 'number' && Number.isInteger(own) && own > 0 ? own : fallback;
}

/**
 * Who may be placed in a shared paper at all.
 *
 * A PUBLISHED bank question, one already held back by the paper this one
 * replaces, or — for a live paper — one held back only by exams that are over
 * (`spent`): its secrecy has done its job, and without this every live exam
 * would take its questions out of the bank for good. A question RESERVED for
 * an exam still to come is that exam's and is never used (D-62); a draft, one waiting for review or an archived one is
 * not in the bank.
 */
export function inSharedPool(
  question: {id: string; status: string},
  ownIds: ReadonlySet<string>,
  spent: ReadonlySet<string> = new Set(),
): boolean {
  if (question.status === 'PUBLISHED') return true;
  return question.status === 'RESERVED' && (ownIds.has(question.id) || spent.has(question.id));
}

/**
 * The cells a paper from the old builder still has empty. It could be saved
 * half-filled, and one that was must never be published (spec §8.1). A
 * generated paper is always whole.
 */
export function missingCells(
  blueprint: Blueprint,
  items: readonly {section: string; chapterCode: string}[],
): ShortCell[] {
  return fullPaperCells(blueprint).flatMap((cell) => {
    const have = items.filter(
      (item) => item.section === cell.section.code && item.chapterCode === cell.chapterCode,
    ).length;
    return have < cell.need
      ? [{chapterCode: cell.chapterCode, section: cell.section.code, need: cell.need, have}]
      : [];
  });
}
