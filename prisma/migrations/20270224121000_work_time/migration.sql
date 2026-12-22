-- Mi día: the real time and the result of a work block.
ALTER TABLE "Task" ADD COLUMN "timerAt" TIMESTAMP(3),
ADD COLUMN "result" TEXT,
ADD COLUMN "resultAt" TIMESTAMP(3);

CREATE TABLE "WorkEntry" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TIMESTAMP(3) NOT NULL,
    "kind" TEXT NOT NULL,
    "minutes" INTEGER,
    "source" TEXT,
    "result" TEXT,
    "text" TEXT,
    "next" TEXT,
    "nextOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WorkEntry_userId_day_idx" ON "WorkEntry"("userId", "day");
CREATE INDEX "WorkEntry_taskId_idx" ON "WorkEntry"("taskId");

ALTER TABLE "WorkEntry" ADD CONSTRAINT "WorkEntry_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkEntry" ADD CONSTRAINT "WorkEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
