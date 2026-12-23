-- Lunes de prospección, delivery 2 (owner, 2026-12-23): the review inside «Cierre de la semana».
-- Additive only: nothing is removed and no existing row changes.
-- Each objective keeps how it ended (the person's own confirmation and optional words) and the figures it had
-- when the week was closed.
ALTER TABLE "WorkGoal" ADD COLUMN "result" TEXT,
ADD COLUMN "resultNote" TEXT,
ADD COLUMN "resultAt" TIMESTAMP(3),
ADD COLUMN "closedRecorded" INTEGER,
ADD COLUMN "closedManual" INTEGER,
ADD COLUMN "closedCounted" BOOLEAN,
ADD COLUMN "closedAt" TIMESTAMP(3);
