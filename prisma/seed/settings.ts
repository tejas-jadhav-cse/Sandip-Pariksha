import type {Prisma} from '@prisma/client';
import {SETTING_DEFAULTS} from '../../lib/settings';

/**
 * The settings rows a fresh database starts with: exactly the keys the app
 * reads, with the defaults it would fall back to anyway (lib/settings.ts).
 *
 * Until Phase 2 this was a separate hand-written list, and its keys had
 * drifted from the ones the app reads (`scoring.mcqWrongOptionZero` against
 * `scoring.mcqWrongOptionZeroes`, `boardExamDate` against `board.examDate`),
 * so the seeded rows were never used. Deriving the list from the one place
 * the app reads makes that drift impossible (DECISIONS.md D-132).
 *
 * Seeding uses `create`-if-absent, never update: re-running the seed must not
 * silently undo a change the super admin made.
 */
export const DEFAULT_SETTINGS: {key: string; value: Prisma.InputJsonValue | null}[] =
  Object.entries(SETTING_DEFAULTS).map(([key, value]) => ({
    key,
    value: structuredClone(value) as Prisma.InputJsonValue,
  }));
