-- School > Class > Course > Subject > Chapter (M10A §2.1).
--
-- The tables keep their old names — Standard is the Class, Stream is the
-- Course (D-89) — and gain the fields the new tree needs. Subject is new and
-- sits between Course and Chapter, so a course can one day teach more than
-- Information Technology, each subject with its own blueprint.

-- CreateTable
CREATE TABLE "School" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "School_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "School_code_key" ON "School"("code");

-- CreateTable
CREATE TABLE "Subject" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subject_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Subject_courseId_name_key" ON "Subject"("courseId", "name");
CREATE INDEX "Subject_courseId_idx" ON "Subject"("courseId");

-- AlterTable: the class gains a school, a display name and an order
ALTER TABLE "Standard" ADD COLUMN "name" TEXT NOT NULL DEFAULT '',
                       ADD COLUMN "schoolId" TEXT,
                       ADD COLUMN "order" INTEGER NOT NULL DEFAULT 0;

-- AlterTable: the course gains an order
ALTER TABLE "Stream" ADD COLUMN "order" INTEGER NOT NULL DEFAULT 0;

-- AlterTable: chapters hang off a subject
ALTER TABLE "Chapter" ADD COLUMN "subjectId" TEXT;

-- AlterTable: so do blueprints
ALTER TABLE "Blueprint" ADD COLUMN "subjectId" TEXT;

-- Backfill, for a database that already holds the college's syllabus.
-- On a fresh one every statement below touches nothing.
INSERT INTO "School" ("id", "code", "name", "shortName", "order", "active")
SELECT 'school_sujc', 'SUJC', 'Sandip University Junior College', 'SUJC', 0, true
WHERE EXISTS (SELECT 1 FROM "Standard");

UPDATE "Standard"
   SET "schoolId" = 'school_sujc',
       "order"    = "number",
       "name"     = CASE "number" WHEN 11 THEN '11th' WHEN 12 THEN '12th'
                                  ELSE "number"::text END
 WHERE "schoolId" IS NULL;

UPDATE "Stream" SET "order" = CASE "code" WHEN 'SCI' THEN 0 WHEN 'COM' THEN 1 ELSE 2 END;

-- One Information Technology subject per existing course.
INSERT INTO "Subject" ("id", "courseId", "name", "code", "order", "createdAt")
SELECT 'subject_it_' || "id", "id", 'Information Technology', 'IT', 0, CURRENT_TIMESTAMP
  FROM "Stream";

UPDATE "Chapter" c SET "subjectId" = 'subject_it_' || c."streamId" WHERE c."subjectId" IS NULL;
UPDATE "Blueprint" b SET "subjectId" = 'subject_it_' || b."streamId" WHERE b."subjectId" IS NULL;

-- A blueprint we cannot re-point has nothing to hang off; there are none in
-- practice, and leaving a dangling row would fail the NOT NULL below.
DELETE FROM "Blueprint" WHERE "subjectId" IS NULL;
DELETE FROM "Chapter" WHERE "subjectId" IS NULL;

ALTER TABLE "Chapter" ALTER COLUMN "subjectId" SET NOT NULL;
ALTER TABLE "Blueprint" ALTER COLUMN "subjectId" SET NOT NULL;

-- Keys and constraints
ALTER TABLE "Standard" ADD CONSTRAINT "Standard_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Subject" ADD CONSTRAINT "Subject_courseId_fkey"
  FOREIGN KEY ("courseId") REFERENCES "Stream"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_subjectId_fkey"
  FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "Chapter_subjectId_number_idx" ON "Chapter"("subjectId", "number");

-- The blueprint moves from the course to the subject.
ALTER TABLE "Blueprint" DROP CONSTRAINT IF EXISTS "Blueprint_streamId_fkey";
DROP INDEX IF EXISTS "Blueprint_streamId_versionId_key";
ALTER TABLE "Blueprint" DROP COLUMN "streamId";
CREATE UNIQUE INDEX "Blueprint_subjectId_versionId_key" ON "Blueprint"("subjectId", "versionId");
ALTER TABLE "Blueprint" ADD CONSTRAINT "Blueprint_subjectId_fkey"
  FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "RoadmapAsset" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "chapterId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PROCESSING',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "storagePrefix" TEXT NOT NULL,
    "entryFile" TEXT NOT NULL,
    "width" INTEGER NOT NULL DEFAULT 0,
    "height" INTEGER NOT NULL DEFAULT 0,
    "thumbKey" TEXT,
    "pdfKey" TEXT,
    "outline" JSONB,
    "searchText" JSONB,
    "failReason" TEXT,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoadmapAsset_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RoadmapAsset_subjectId_chapterId_key" ON "RoadmapAsset"("subjectId", "chapterId");
CREATE INDEX "RoadmapAsset_subjectId_idx" ON "RoadmapAsset"("subjectId");
