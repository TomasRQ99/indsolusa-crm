-- Informe semanal de mi equipo (owner, 2026-12-23, weekly emails, Email 2): the report about one person and week.
-- Additive only: one new table and one new column that may be empty; nothing is removed and no existing row changes.
-- "WeekReport" keeps, per person and week, the facts SOLU calculated and the suggestions as they went out, so the
-- leader and the person discuss the same figures. "frozenAt" is set when it first goes out; nothing changes after.
CREATE TABLE "WeekReport" (
    "id" TEXT NOT NULL,
    "week" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "aiState" TEXT NOT NULL,
    "frozenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeekReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WeekReport_week_userId_key" ON "WeekReport"("week", "userId");
CREATE INDEX "WeekReport_userId_week_idx" ON "WeekReport"("userId", "week");

ALTER TABLE "WeekReport" ADD CONSTRAINT "WeekReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- «Preparar conversación»: the points of the weekly report the leader chose as the agenda of a one-on-one.
ALTER TABLE "DevelopmentMeeting" ADD COLUMN "points" JSONB;
