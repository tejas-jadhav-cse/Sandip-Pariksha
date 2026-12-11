-- Search over what the posters print (spec §8).
--
-- Two indexes, because students search two different ways. A board term
-- typed in full ("datetime-local", "image map") wants a proper full-text
-- match; a half-remembered one ("datetim", "imagemap") wants trigrams. One
-- without the other leaves a visible hole.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- The generated column keeps the vector in step with the text by itself, so
-- there is no trigger to forget and no way for an update to leave the index
-- stale.
--
-- 'simple' rather than 'english': these lines are full of tags and
-- attributes — <input>, http-equiv, datetime-local — and the English stemmer
-- mangles them. Stemming "hosting" to "host" matters less here than finding
-- "<iframe>" at all.
ALTER TABLE "RoadmapTextLine"
  ADD COLUMN "searchVector" tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', coalesce("text", ''))) STORED;

CREATE INDEX "RoadmapTextLine_search_idx"
  ON "RoadmapTextLine" USING GIN ("searchVector");

CREATE INDEX "RoadmapTextLine_trgm_idx"
  ON "RoadmapTextLine" USING GIN ("text" gin_trgm_ops);

-- Node labels carry more weight than body lines (§8), and are searched on
-- their own as well as through the lines.
ALTER TABLE "RoadmapNode"
  ADD COLUMN "searchVector" tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce("label", '')), 'A') ||
    setweight(to_tsvector('simple', coalesce("summary", '')), 'B')
  ) STORED;

CREATE INDEX "RoadmapNode_search_idx"
  ON "RoadmapNode" USING GIN ("searchVector");

CREATE INDEX "RoadmapNode_label_trgm_idx"
  ON "RoadmapNode" USING GIN ("label" gin_trgm_ops);
