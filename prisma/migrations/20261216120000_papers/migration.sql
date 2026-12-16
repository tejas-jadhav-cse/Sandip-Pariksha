-- Faculty Papers (DECISIONS.md D-126).
--
-- A question that arrives with a model paper or a PYQ can be kept out of
-- Practice and generated mock tests; everything already in the bank stays in.
-- A paper may carry the original PDF it was set from.

-- AlterTable
ALTER TABLE "Question" ADD COLUMN "inPractice" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Paper" ADD COLUMN "pdfKey" TEXT;
