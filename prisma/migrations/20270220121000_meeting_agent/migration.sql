-- MI DÍA → Reuniones: the note-taking assistant's heartbeat (one row), kept out of the audited settings table.
-- CreateTable
CREATE TABLE "MeetingAgent" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "seenAt" TIMESTAMP(3) NOT NULL,
    "computer" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "MeetingAgent_pkey" PRIMARY KEY ("id")
);
