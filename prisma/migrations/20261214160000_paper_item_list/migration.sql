-- D-117: a generated paper (one student's draw) keeps its question list as
-- one JSON value instead of ~57 PaperItem rows. Shared papers keep rows.
ALTER TABLE "Paper" ADD COLUMN "itemList" JSONB;

UPDATE "Paper" p
SET "itemList" = sub.list
FROM (
    SELECT i."paperId",
           jsonb_agg(
               jsonb_build_object('s', i."section", 'p', i."position", 'q', i."questionId")
               || CASE WHEN i."orGroup" IS NULL THEN '{}'::jsonb
                       ELSE jsonb_build_object('o', i."orGroup") END
               ORDER BY i."section", i."position"
           ) AS list
    FROM "PaperItem" i
    GROUP BY i."paperId"
) sub
WHERE sub."paperId" = p."id" AND p."forUserId" IS NOT NULL;

DELETE FROM "PaperItem" i
USING "Paper" p
WHERE p."id" = i."paperId" AND p."forUserId" IS NOT NULL AND p."itemList" IS NOT NULL;
