-- Closing an order: delivered, documented and invoiced (owner, 2026-12-17). Only adds.
-- CreateTable
CREATE TABLE "OrderClosing" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" TEXT NOT NULL,
    "closedByName" TEXT NOT NULL,
    "closingDate" TIMESTAMP(3) NOT NULL,
    "missingReason" TEXT,
    "missing" JSONB,
    "summary" JSONB NOT NULL,
    "reopenedAt" TIMESTAMP(3),
    "reopenedByName" TEXT,
    "reopenReason" TEXT,

    CONSTRAINT "OrderClosing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderClosing_dealId_idx" ON "OrderClosing"("dealId");

-- AddForeignKey
ALTER TABLE "OrderClosing" ADD CONSTRAINT "OrderClosing_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
