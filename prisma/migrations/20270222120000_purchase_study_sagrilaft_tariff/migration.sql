-- Estudio de mercado de compra, SAGRILAFT del proveedor y posición arancelaria (owner, 2026-12-07). Additive only.

-- CreateTable
CREATE TABLE "PurchaseStudy" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "chosenKey" TEXT,
    "chosenLabel" TEXT,
    "reason" TEXT,
    "decidedById" TEXT NOT NULL,
    "decidedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseStudy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierReview" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "kind" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "checks" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "partners" TEXT,
    "provider" TEXT,
    "mapsUrl" TEXT,
    "mapsAddress" TEXT,
    "note" TEXT,
    "recordedById" TEXT NOT NULL,
    "recordedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierReviewFile" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierReviewFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TariffCheck" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "lang" TEXT NOT NULL DEFAULT 'ES',
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "failCode" TEXT,
    "failNote" TEXT,
    "result" JSONB,
    "confirmedAt" TIMESTAMP(3),
    "confirmedBy" TEXT,
    "confirmedNote" TEXT,
    "searches" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DECIMAL(10,5),
    "userId" TEXT,
    "userName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "TariffCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseStudy_dealId_createdAt_idx" ON "PurchaseStudy"("dealId", "createdAt");

-- CreateIndex
CREATE INDEX "SupplierReview_supplierId_reviewedAt_idx" ON "SupplierReview"("supplierId", "reviewedAt");

-- CreateIndex
CREATE INDEX "SupplierReviewFile_reviewId_idx" ON "SupplierReviewFile"("reviewId");

-- CreateIndex
CREATE INDEX "TariffCheck_dealId_createdAt_idx" ON "TariffCheck"("dealId", "createdAt");

-- AddForeignKey
ALTER TABLE "PurchaseStudy" ADD CONSTRAINT "PurchaseStudy_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierReview" ADD CONSTRAINT "SupplierReview_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierReviewFile" ADD CONSTRAINT "SupplierReviewFile_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "SupplierReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TariffCheck" ADD CONSTRAINT "TariffCheck_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
