-- Mi día · «Mi cierre de hoy» and «Cierre de la semana»: the person closed the day or the week.
CREATE TABLE "WorkClose" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "day" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "noteVia" TEXT,
    "noteTaskId" TEXT,
    "figures" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkClose_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkClose_userId_kind_day_key" ON "WorkClose"("userId", "kind", "day");

ALTER TABLE "WorkClose" ADD CONSTRAINT "WorkClose_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
