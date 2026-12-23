-- Mi semana por correo (owner, 2026-12-23): the weekly email of each person's own week.
-- Additive only: one new table; nothing is removed and no existing row changes.
-- One row per recipient, week and kind of weekly email, written before the email leaves, so each person receives
-- each one once per week even if the server restarts or two rounds run together. "data" keeps the week as that email
-- told it, so the person can open it later exactly as it went out.
CREATE TABLE "WeekMailSend" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "week" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENDING',
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "toAddr" TEXT,
    "subject" TEXT,
    "sentAt" TIMESTAMP(3),
    "error" TEXT,
    "data" JSONB,
    "reviewedByName" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "review" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeekMailSend_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WeekMailSend_kind_week_userId_key" ON "WeekMailSend"("kind", "week", "userId");
CREATE INDEX "WeekMailSend_week_status_idx" ON "WeekMailSend"("week", "status");

ALTER TABLE "WeekMailSend" ADD CONSTRAINT "WeekMailSend_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
