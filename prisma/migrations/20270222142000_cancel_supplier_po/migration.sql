-- «Cancelar orden»: a released supplier order is cancelled with a reason, never deleted (owner, 2026-12-17). Only adds.
-- AlterTable
ALTER TABLE "SupplierPO" ADD COLUMN     "cancelNote" TEXT,
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelResolved" JSONB,
ADD COLUMN     "cancelSeen" JSONB,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT,
ADD COLUMN     "cancelledByName" TEXT;
