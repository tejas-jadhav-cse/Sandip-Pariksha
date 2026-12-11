-- CreateEnum
CREATE TYPE "RoadmapKind" AS ENUM ('COMPLETE', 'CHAPTER');

-- CreateEnum
CREATE TYPE "RoadmapStatus" AS ENUM ('PROCESSING', 'NEEDS_REVIEW', 'LIVE', 'ARCHIVED', 'FAILED');

-- CreateEnum
CREATE TYPE "NodeLevel" AS ENUM ('CHAPTER', 'SECTION', 'GROUP', 'LEAF', 'TOPIC', 'SUBNODE');

-- CreateEnum
CREATE TYPE "CalloutKind" AS ENUM ('EXAM_TIP', 'MEMORY_TRICK', 'REAL_WORLD', 'FROM_BOOK', 'ADVANTAGE', 'LIMITATION');

-- CreateEnum
CREATE TYPE "RegionKind" AS ENUM ('COMPARE_TABLE', 'DIAGRAM', 'CREDITS', 'HEADER');

-- CreateEnum
CREATE TYPE "NodeStatus" AS ENUM ('DONE', 'LEARNING', 'SKIPPED');

-- CreateTable
CREATE TABLE "RoadmapDocument" (
    "id" TEXT NOT NULL,
    "streamId" TEXT NOT NULL,
    "kind" "RoadmapKind" NOT NULL,
    "chapterId" TEXT,
    "revision" INTEGER NOT NULL,
    "status" "RoadmapStatus" NOT NULL DEFAULT 'PROCESSING',
    "title" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "sourceSha256" TEXT NOT NULL,
    "htmlKey" TEXT,
    "width" DOUBLE PRECISION NOT NULL,
    "height" DOUBLE PRECISION NOT NULL,
    "imageWidth" INTEGER NOT NULL,
    "imageHeight" INTEGER NOT NULL,
    "tileScale" INTEGER NOT NULL DEFAULT 2,
    "dziPrefix" TEXT NOT NULL,
    "thumbKey" TEXT,
    "minimapKey" TEXT,
    "declaredCounts" JSONB,
    "foundCounts" JSONB,
    "creditsBox" JSONB NOT NULL,
    "creditsText" TEXT,
    "extractionLog" JSONB,
    "uploadedById" TEXT NOT NULL,
    "publishedById" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoadmapDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadmapNode" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "parentId" TEXT,
    "level" "NodeLevel" NOT NULL,
    "label" TEXT NOT NULL,
    "sectionCode" TEXT,
    "summary" TEXT,
    "body" TEXT[],
    "box" JSONB NOT NULL,
    "order" INTEGER NOT NULL,
    "side" TEXT,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "reviewed" BOOLEAN NOT NULL DEFAULT false,
    "conceptIds" TEXT[],

    CONSTRAINT "RoadmapNode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadmapCallout" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "nodeId" TEXT,
    "kind" "CalloutKind" NOT NULL,
    "text" TEXT NOT NULL,
    "box" JSONB NOT NULL,

    CONSTRAINT "RoadmapCallout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadmapRegion" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "kind" "RegionKind" NOT NULL,
    "label" TEXT,
    "nodeId" TEXT,
    "box" JSONB NOT NULL,

    CONSTRAINT "RoadmapRegion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadmapTextLine" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "nodeId" TEXT,
    "text" TEXT NOT NULL,
    "box" JSONB NOT NULL,

    CONSTRAINT "RoadmapTextLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadmapKeyAlias" (
    "oldKey" TEXT NOT NULL,
    "newKey" TEXT NOT NULL,
    "streamId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoadmapKeyAlias_pkey" PRIMARY KEY ("oldKey")
);

-- CreateTable
CREATE TABLE "NodeProgress" (
    "studentId" TEXT NOT NULL,
    "streamId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "status" "NodeStatus" NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NodeProgress_pkey" PRIMARY KEY ("studentId","key")
);

-- CreateIndex
CREATE INDEX "RoadmapDocument_streamId_kind_status_idx" ON "RoadmapDocument"("streamId", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RoadmapDocument_streamId_kind_chapterId_revision_key" ON "RoadmapDocument"("streamId", "kind", "chapterId", "revision");

-- CreateIndex
CREATE INDEX "RoadmapNode_key_idx" ON "RoadmapNode"("key");

-- CreateIndex
CREATE INDEX "RoadmapNode_documentId_level_idx" ON "RoadmapNode"("documentId", "level");

-- CreateIndex
CREATE INDEX "RoadmapNode_parentId_idx" ON "RoadmapNode"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "RoadmapNode_documentId_key_key" ON "RoadmapNode"("documentId", "key");

-- CreateIndex
CREATE INDEX "RoadmapCallout_documentId_kind_idx" ON "RoadmapCallout"("documentId", "kind");

-- CreateIndex
CREATE INDEX "RoadmapCallout_nodeId_idx" ON "RoadmapCallout"("nodeId");

-- CreateIndex
CREATE INDEX "RoadmapRegion_documentId_kind_idx" ON "RoadmapRegion"("documentId", "kind");

-- CreateIndex
CREATE INDEX "RoadmapTextLine_documentId_idx" ON "RoadmapTextLine"("documentId");

-- CreateIndex
CREATE INDEX "RoadmapTextLine_nodeId_idx" ON "RoadmapTextLine"("nodeId");

-- CreateIndex
CREATE INDEX "RoadmapKeyAlias_newKey_idx" ON "RoadmapKeyAlias"("newKey");

-- CreateIndex
CREATE INDEX "NodeProgress_streamId_key_idx" ON "NodeProgress"("streamId", "key");

-- CreateIndex
CREATE INDEX "NodeProgress_studentId_status_idx" ON "NodeProgress"("studentId", "status");

-- AddForeignKey
ALTER TABLE "RoadmapDocument" ADD CONSTRAINT "RoadmapDocument_streamId_fkey" FOREIGN KEY ("streamId") REFERENCES "Stream"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapDocument" ADD CONSTRAINT "RoadmapDocument_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapDocument" ADD CONSTRAINT "RoadmapDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapDocument" ADD CONSTRAINT "RoadmapDocument_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapNode" ADD CONSTRAINT "RoadmapNode_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "RoadmapDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapNode" ADD CONSTRAINT "RoadmapNode_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "RoadmapNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapCallout" ADD CONSTRAINT "RoadmapCallout_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "RoadmapDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapRegion" ADD CONSTRAINT "RoadmapRegion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "RoadmapDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapTextLine" ADD CONSTRAINT "RoadmapTextLine_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "RoadmapDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NodeProgress" ADD CONSTRAINT "NodeProgress_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
