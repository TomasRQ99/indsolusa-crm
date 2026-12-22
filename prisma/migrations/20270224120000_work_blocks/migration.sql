-- Mi semana: a work block is a to-do with time. It gains its family of work, activity, purpose, the related
-- object, the suggestion it answers and the weekly series it comes from. Each person keeps a share of the week
-- free for urgencies (20 % unless they change it).
ALTER TABLE "Task" ADD COLUMN "family" TEXT,
ADD COLUMN "activity" TEXT,
ADD COLUMN "purpose" TEXT,
ADD COLUMN "refLabel" TEXT,
ADD COLUMN "refHref" TEXT,
ADD COLUMN "sourceKey" TEXT,
ADD COLUMN "seriesId" TEXT,
ADD COLUMN "seriesDay" TIMESTAMP(3),
ADD COLUMN "delegatedByName" TEXT;

ALTER TABLE "User" ADD COLUMN "bufferPct" INTEGER NOT NULL DEFAULT 20;

CREATE TABLE "WorkSeries" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "family" TEXT NOT NULL,
    "activity" TEXT,
    "weekdays" INTEGER[],
    "startMin" INTEGER NOT NULL,
    "minutes" INTEGER NOT NULL,
    "startsOn" TIMESTAMP(3) NOT NULL,
    "pausedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "skipped" TIMESTAMP(3)[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkSeries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkSuggestionMark" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "until" TIMESTAMP(3),
    "toName" TEXT,
    "tone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkSuggestionMark_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WorkSeries_userId_idx" ON "WorkSeries"("userId");

CREATE UNIQUE INDEX "WorkSuggestionMark_userId_key_key" ON "WorkSuggestionMark"("userId", "key");

CREATE INDEX "Task_assigneeId_plannedFor_idx" ON "Task"("assigneeId", "plannedFor");

CREATE UNIQUE INDEX "Task_seriesId_seriesDay_key" ON "Task"("seriesId", "seriesDay");

ALTER TABLE "Task" ADD CONSTRAINT "Task_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "WorkSeries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "WorkSeries" ADD CONSTRAINT "WorkSeries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WorkSuggestionMark" ADD CONSTRAINT "WorkSuggestionMark_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
