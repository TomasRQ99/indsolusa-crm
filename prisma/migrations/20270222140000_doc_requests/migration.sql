-- Documents asked of accounting for a delivery (owner, 2026-12-17). Only adds.
-- AlterTable
ALTER TABLE "DispatchOrder" ADD COLUMN     "noDocsReason" TEXT;

-- CreateTable
CREATE TABLE "DocRequest" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "dispatchOrderId" TEXT,
    "deliveryId" TEXT,
    "lines" JSONB NOT NULL,
    "wantsRemision" BOOLEAN NOT NULL,
    "wantsInvoice" BOOLEAN NOT NULL,
    "note" TEXT,
    "state" TEXT NOT NULL DEFAULT 'REQUESTED',
    "requestedById" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "takenById" TEXT,
    "takenAt" TIMESTAMP(3),
    "remisionNumber" TEXT,
    "invoiceNumber" TEXT,
    "invoiceDate" TIMESTAMP(3),
    "invoiceTotal" DECIMAL(16,2),
    "invoiceCurrency" TEXT,
    "question" TEXT,
    "questionByName" TEXT,
    "questionAt" TIMESTAMP(3),
    "answer" TEXT,
    "answeredByName" TEXT,
    "answeredAt" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),
    "readyByName" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledByName" TEXT,
    "cancelReason" TEXT,

    CONSTRAINT "DocRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocRequestFile" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersededAt" TIMESTAMP(3),

    CONSTRAINT "DocRequestFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocRequest_code_key" ON "DocRequest"("code");

-- CreateIndex
CREATE INDEX "DocRequest_dealId_idx" ON "DocRequest"("dealId");

-- CreateIndex
CREATE INDEX "DocRequest_state_idx" ON "DocRequest"("state");

-- CreateIndex
CREATE INDEX "DocRequest_dispatchOrderId_idx" ON "DocRequest"("dispatchOrderId");

-- CreateIndex
CREATE INDEX "DocRequest_deliveryId_idx" ON "DocRequest"("deliveryId");

-- CreateIndex
CREATE INDEX "DocRequestFile_requestId_idx" ON "DocRequestFile"("requestId");

-- AddForeignKey
ALTER TABLE "DocRequest" ADD CONSTRAINT "DocRequest_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocRequest" ADD CONSTRAINT "DocRequest_dispatchOrderId_fkey" FOREIGN KEY ("dispatchOrderId") REFERENCES "DispatchOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocRequest" ADD CONSTRAINT "DocRequest_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocRequest" ADD CONSTRAINT "DocRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocRequest" ADD CONSTRAINT "DocRequest_takenById_fkey" FOREIGN KEY ("takenById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocRequestFile" ADD CONSTRAINT "DocRequestFile_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DocRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

