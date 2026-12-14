-- D-118: the saved-questions list and the wrong-answers list are removed
-- from the student side. Dev data only.
DROP TABLE IF EXISTS "Bookmark";

-- Practice sessions keep their counts; the question ids were only there for
-- the wrong-answers list.
ALTER TABLE "PracticeSession" DROP COLUMN IF EXISTS "wrongQuestionIds";
ALTER TABLE "PracticeSession" DROP COLUMN IF EXISTS "correctQuestionIds";
