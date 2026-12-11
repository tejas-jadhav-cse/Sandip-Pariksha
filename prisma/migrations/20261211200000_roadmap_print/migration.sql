-- The original upload, kept so a re-render needs no second upload.
ALTER TABLE "RoadmapAsset" ADD COLUMN "sourceKey" TEXT;

-- The A4 version, generated in the same render pass as the tall one.
ALTER TABLE "RoadmapAsset" ADD COLUMN "printPdfKey" TEXT;

-- Notes for the teacher that are not failures: a page reaching another
-- origin renders here and loses those files behind the viewer's CSP.
ALTER TABLE "RoadmapAsset" ADD COLUMN "warnings" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- One complete-syllabus roadmap per subject.
--
-- "@@unique([subjectId, chapterId])" does not give this. Postgres treats
-- every NULL as distinct in a unique index, so the composite constrains the
-- per-chapter rows and lets a subject collect any number of rows with
-- chapterId IS NULL — which is exactly the complete-syllabus roadmap. A
-- partial index says the thing the composite only looks like it says.
CREATE UNIQUE INDEX "RoadmapAsset_subject_complete_key"
  ON "RoadmapAsset"("subjectId")
  WHERE "chapterId" IS NULL;
