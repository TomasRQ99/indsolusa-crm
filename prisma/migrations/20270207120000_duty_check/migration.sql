-- "Calcular con IA" beside Impuestos on the cost sheet (owner, 2026-11-30): one row per check of duties and taxes
-- made with the AI for a Need. Additive: a new table, nothing existing changes.
CREATE TABLE "DutyCheck" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "quoteId" TEXT,
    "input" JSONB NOT NULL,
    "lang" TEXT NOT NULL DEFAULT 'ES',
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "failCode" TEXT,
    "failNote" TEXT,
    "result" JSONB,
    "chosen" INTEGER,
    "chosenAmount" DECIMAL(14,2),
    "chosenAt" TIMESTAMP(3),
    "chosenBy" TEXT,
    "searches" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DECIMAL(10,5),
    "userId" TEXT,
    "userName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "DutyCheck_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DutyCheck_dealId_createdAt_idx" ON "DutyCheck"("dealId", "createdAt");

ALTER TABLE "DutyCheck" ADD CONSTRAINT "DutyCheck_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
