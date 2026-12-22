-- MI DÍA → Reuniones: the meeting's score (Sandler, Carnegie, efficiency) and meetings the assistant registers from the calendar
ALTER TABLE "Meeting" ADD COLUMN "score" INTEGER;
ALTER TABLE "Meeting" ADD COLUMN "agentRef" TEXT;
CREATE UNIQUE INDEX "Meeting_agentRef_key" ON "Meeting"("agentRef");
