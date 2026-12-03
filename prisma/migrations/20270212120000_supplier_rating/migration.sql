-- The team's rating of a supplier once the products of a purchase arrive: 1 to 5 on five points, one per purchase.
CREATE TABLE "SupplierRating" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierPoId" TEXT NOT NULL,
    "delivery" INTEGER,
    "price" INTEGER,
    "replies" INTEGER,
    "availability" INTEGER,
    "truth" INTEGER,
    "note" TEXT,
    "ratedById" TEXT NOT NULL,
    "ratedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierRating_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SupplierRating_supplierPoId_key" ON "SupplierRating"("supplierPoId");
CREATE INDEX "SupplierRating_supplierId_idx" ON "SupplierRating"("supplierId");

ALTER TABLE "SupplierRating" ADD CONSTRAINT "SupplierRating_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SupplierRating" ADD CONSTRAINT "SupplierRating_supplierPoId_fkey" FOREIGN KEY ("supplierPoId") REFERENCES "SupplierPO"("id") ON DELETE CASCADE ON UPDATE CASCADE;
