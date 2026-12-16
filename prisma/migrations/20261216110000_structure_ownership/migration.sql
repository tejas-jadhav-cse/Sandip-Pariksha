-- Who made a class, course or chapter, and which school a teacher works in
-- (DECISIONS.md D-124). Faculty may delete only what they created, in their
-- own school; rows that predate this (the seed) have no creator and only the
-- super admin deletes them. Subject already had its createdById.

-- AlterTable
ALTER TABLE "Standard" ADD COLUMN "createdById" TEXT;

-- AlterTable
ALTER TABLE "Stream" ADD COLUMN "createdById" TEXT;

-- AlterTable
ALTER TABLE "Chapter" ADD COLUMN "createdById" TEXT;

-- AlterTable: null means the first school, which is every teacher today.
ALTER TABLE "FacultyProfile" ADD COLUMN "schoolId" TEXT;
