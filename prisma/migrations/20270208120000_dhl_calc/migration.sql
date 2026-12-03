-- "Calculadora DHL" on the cost sheet (owner, 2026-12-03): one row per calculation of DHL freight, surcharges and
-- customs agency charges made for a Need. Additive: a new table, nothing existing changes.
CREATE TABLE "DhlCalc" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "quoteId" TEXT,
    "input" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "tariff" TEXT NOT NULL,
    "transportUsd" DECIMAL(14,2) NOT NULL,
    "customsUsd" DECIMAL(14,2),
    "applied" JSONB,
    "appliedAt" TIMESTAMP(3),
    "appliedBy" TEXT,
    "userId" TEXT,
    "userName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DhlCalc_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DhlCalc_dealId_createdAt_idx" ON "DhlCalc"("dealId", "createdAt");

ALTER TABLE "DhlCalc" ADD CONSTRAINT "DhlCalc_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
