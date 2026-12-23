-- Lunes de prospección (owner, 2026-12-22). Additive only: nothing is removed and no existing row changes.
-- The person's weekly commitment is a repeating block with a mark ("kind"); the objectives of the week are a new
-- table; a prospect gains who explores it and when someone decided on it.
ALTER TABLE "WorkSeries" ADD COLUMN "kind" TEXT;

ALTER TABLE "Prospect" ADD COLUMN "ownerId" TEXT,
ADD COLUMN "ownerName" TEXT,
ADD COLUMN "decidedAt" TIMESTAMP(3),
ADD COLUMN "decidedById" TEXT;

CREATE TABLE "WorkGoal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "week" TIMESTAMP(3) NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "target" INTEGER NOT NULL,
    "manual" INTEGER NOT NULL DEFAULT 0,
    "refKind" TEXT,
    "refId" TEXT,
    "refLabel" TEXT,
    "sourceKey" TEXT,
    "fromGoalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkGoal_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WorkGoal_userId_week_idx" ON "WorkGoal"("userId", "week");

ALTER TABLE "WorkGoal" ADD CONSTRAINT "WorkGoal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
