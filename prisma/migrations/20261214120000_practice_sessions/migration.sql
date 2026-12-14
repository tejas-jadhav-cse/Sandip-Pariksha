-- v2 §4: practice is checked in the browser and saved as one summary per
-- session. Nothing is written per answered question any more.

-- CreateTable
CREATE TABLE "PracticeSession" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "streamId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "chapterId" TEXT,
    "conceptId" TEXT,
    "attempted" INTEGER NOT NULL,
    "correct" INTEGER NOT NULL,
    "timeTakenS" INTEGER NOT NULL,
    "wrongQuestionIds" TEXT[],
    "correctQuestionIds" TEXT[],
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticeSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PracticeSession_clientId_key" ON "PracticeSession"("clientId");

-- CreateIndex
CREATE INDEX "PracticeSession_userId_endedAt_idx" ON "PracticeSession"("userId", "endedAt");

-- AddForeignKey
ALTER TABLE "PracticeSession" ADD CONSTRAINT "PracticeSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing practice attempts (QUICK, CONCEPT, CHAPTER, PRACTICE) are
-- summarised into sessions, so Mistakes, weak concepts and the activity map
-- keep their history, and then removed with their per-answer rows (D-113).
INSERT INTO "PracticeSession" (
    "id", "clientId", "userId", "streamId", "subjectId", "kind", "chapterId", "conceptId",
    "attempted", "correct", "timeTakenS", "wrongQuestionIds", "correctQuestionIds",
    "startedAt", "endedAt"
)
SELECT
    'mig' || a."id",
    'migrated:' || a."id",
    a."userId",
    p."streamId",
    s."subjectId",
    CASE p."kind" WHEN 'CHAPTER' THEN 'CHAPTER' WHEN 'PRACTICE' THEN 'MISTAKES' ELSE 'CONCEPT' END,
    s."chapterId",
    CASE WHEN s."concepts" = 1 THEN s."conceptId" ELSE NULL END,
    s."attempted",
    s."correct",
    LEAST(GREATEST(EXTRACT(EPOCH FROM (a."submittedAt" - a."startedAt"))::int, 0), 86400),
    s."wrong",
    s."right",
    a."startedAt",
    a."submittedAt"
FROM "Attempt" a
JOIN "Paper" p ON p."id" = a."paperId"
JOIN (
    SELECT
        r."attemptId",
        count(*) FILTER (WHERE r."isCorrect" IS NOT NULL)::int AS "attempted",
        count(*) FILTER (WHERE r."isCorrect")::int AS "correct",
        coalesce(array_agg(r."questionId") FILTER (WHERE r."isCorrect" = false), '{}') AS "wrong",
        coalesce(array_agg(r."questionId") FILTER (WHERE r."isCorrect" = true), '{}') AS "right",
        (array_agg(ch."id"))[1] AS "chapterId",
        (array_agg(ch."subjectId"))[1] AS "subjectId",
        (array_agg(q."conceptId"))[1] AS "conceptId",
        count(DISTINCT q."conceptId")::int AS "concepts"
    FROM "Response" r
    JOIN "Question" q ON q."id" = r."questionId"
    JOIN "Concept" c ON c."id" = q."conceptId"
    JOIN "Topic" t ON t."id" = c."topicId"
    JOIN "Chapter" ch ON ch."id" = t."chapterId"
    GROUP BY r."attemptId"
) s ON s."attemptId" = a."id"
WHERE p."kind" IN ('QUICK', 'CONCEPT', 'CHAPTER', 'PRACTICE')
  AND a."status" = 'SUBMITTED'
  AND a."submittedAt" IS NOT NULL
  AND s."attempted" > 0;

DELETE FROM "IntegrityEvent" WHERE "attemptId" IN (
    SELECT a."id" FROM "Attempt" a JOIN "Paper" p ON p."id" = a."paperId"
    WHERE p."kind" IN ('QUICK', 'CONCEPT', 'CHAPTER', 'PRACTICE'));
DELETE FROM "Response" WHERE "attemptId" IN (
    SELECT a."id" FROM "Attempt" a JOIN "Paper" p ON p."id" = a."paperId"
    WHERE p."kind" IN ('QUICK', 'CONCEPT', 'CHAPTER', 'PRACTICE'));
DELETE FROM "Attempt" WHERE "paperId" IN (
    SELECT "id" FROM "Paper" WHERE "kind" IN ('QUICK', 'CONCEPT', 'CHAPTER', 'PRACTICE'));
DELETE FROM "PaperItem" WHERE "paperId" IN (
    SELECT "id" FROM "Paper" WHERE "kind" IN ('QUICK', 'CONCEPT', 'CHAPTER', 'PRACTICE'));
DELETE FROM "Paper" WHERE "kind" IN ('QUICK', 'CONCEPT', 'CHAPTER', 'PRACTICE');
