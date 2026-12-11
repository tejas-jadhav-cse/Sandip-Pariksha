-- The per-concept mind map, removed by owner decision (DECISIONS.md D-106).
--
-- The product does not offer a mind map for each concept. The **chapter**
-- mind map stays: it is a different slot, a different file and a different
-- thing, and nobody asked for it to go.
--
-- The rows go before the enum value does, because Postgres will not drop a
-- value a row still uses. Their files are left in object storage: this
-- migration cannot reach it, and a migration that silently deleted a
-- teacher's uploads would be the wrong kind of thorough. The owner runs
-- `pnpm content:sweep-orphans` afterwards (scripts/content/sweep-orphans.mts),
-- which lists what is unreferenced and removes it on --delete.
DELETE FROM "ContentItem" WHERE "slot" = 'CONCEPT_MINDMAP';

-- Postgres cannot drop one value from an enum, so the type is rebuilt.
ALTER TYPE "ContentSlot" RENAME TO "ContentSlot_old";

CREATE TYPE "ContentSlot" AS ENUM (
  'CHAPTER_MINDMAP',
  'CHAPTER_NOTES',
  'CHAPTER_PRACTICAL',
  'CONCEPT_EXPLANATION',
  'CONCEPT_EXTRA'
);

ALTER TABLE "ContentItem"
  ALTER COLUMN "slot" TYPE "ContentSlot" USING "slot"::text::"ContentSlot";

DROP TYPE "ContentSlot_old";
