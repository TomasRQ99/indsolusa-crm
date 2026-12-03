-- Reports on a supplier (lied about the product, stopped answering, delivered late...) kept with its rating,
-- and the "arrived earlier than expected" notice on a purchase order.
ALTER TABLE "SupplierRating" ADD COLUMN "problems" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "SupplierPO" ADD COLUMN "earlyDays" INTEGER,
ADD COLUMN "earlyExpected" TIMESTAMP(3),
ADD COLUMN "earlyBasis" TEXT,
ADD COLUMN "earlyAckAt" TIMESTAMP(3),
ADD COLUMN "earlyAckByName" TEXT,
ADD COLUMN "earlyAckHow" TEXT;
