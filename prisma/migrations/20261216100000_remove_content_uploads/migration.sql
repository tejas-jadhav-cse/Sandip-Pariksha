-- The faculty content uploads are gone (DECISIONS.md D-123).
--
-- Faculty upload four things now: students (and batches), roadmaps,
-- questions and papers. Everything a student needs to know about the
-- syllabus comes from the roadmaps, so the per-chapter and per-concept PDF
-- slots, their table and their enum go. Development data only.
--
-- The stored files are not reachable from SQL. With the table gone every
-- object under content/ is unreferenced; the owner removes them with
-- `pnpm content:sweep-orphans --delete` (scripts/content/sweep-orphans.mts).

-- DropForeignKey
ALTER TABLE "ContentItem" DROP CONSTRAINT "ContentItem_chapterId_fkey";

-- DropForeignKey
ALTER TABLE "ContentItem" DROP CONSTRAINT "ContentItem_conceptId_fkey";

-- DropTable
DROP TABLE "ContentItem";

-- DropEnum
DROP TYPE "ContentSlot";
