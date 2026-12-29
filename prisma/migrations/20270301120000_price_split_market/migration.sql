-- Price split on the customer's document and market price research (owner, 2026-12-29).
-- Additive only: two new columns on "Quote" and one new table; nothing is removed and no existing row changes.
-- "priceSplit": the document shows product, shipping, duties and packing as separate priced rows (the default).
-- "splitSnap": the share of the price each row carried on the day the quote was presented; stays empty on quotes
-- presented before today, so those keep the document the customer received.
ALTER TABLE "Quote" ADD COLUMN "priceSplit" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Quote" ADD COLUMN "splitSnap" JSONB;

-- «Investigar el precio de mercado» on the cost sheet: one row per research asked.
CREATE TABLE "PriceStudy" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "quoteId" TEXT,
    "input" JSONB NOT NULL,
    "lang" TEXT NOT NULL DEFAULT 'ES',
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "failCode" TEXT,
    "failNote" TEXT,
    "result" JSONB,
    "searches" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DECIMAL(10,5),
    "userId" TEXT,
    "userName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "PriceStudy_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PriceStudy_dealId_createdAt_idx" ON "PriceStudy"("dealId", "createdAt");

ALTER TABLE "PriceStudy" ADD CONSTRAINT "PriceStudy_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
