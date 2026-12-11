-- M10A simplified (D-88): the roadmap is the uploaded HTML, shown as it is.
-- Nothing is extracted into a node tree, nothing is reviewed, and nothing is
-- recorded per student — so every table those three things needed goes.

-- DropTable
DROP TABLE IF EXISTS "NodeProgress";
DROP TABLE IF EXISTS "RoadmapKeyAlias";
DROP TABLE IF EXISTS "RoadmapTextLine";
DROP TABLE IF EXISTS "RoadmapCallout";
DROP TABLE IF EXISTS "RoadmapRegion";
DROP TABLE IF EXISTS "RoadmapNode";
DROP TABLE IF EXISTS "RoadmapDocument";

-- DropEnum
DROP TYPE IF EXISTS "NodeStatus";
DROP TYPE IF EXISTS "RegionKind";
DROP TYPE IF EXISTS "CalloutKind";
DROP TYPE IF EXISTS "NodeLevel";
DROP TYPE IF EXISTS "RoadmapStatus";
DROP TYPE IF EXISTS "RoadmapKind";
