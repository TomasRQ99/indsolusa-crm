-- Cierre de órdenes, part 5: team mailboxes of the company's Microsoft 365 that Gerencia adds, who opens them, and
-- the replies sent from the mailbox screen (who, from which mailbox, to whom; never the text).
-- Only adds.
CREATE TABLE "TeamMailbox" (
    "id" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "addedById" TEXT NOT NULL,
    "addedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedByName" TEXT,

    CONSTRAINT "TeamMailbox_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TeamMailboxAccess" (
    "id" TEXT NOT NULL,
    "mailboxId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "grantedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamMailboxAccess_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MailboxReply" (
    "id" TEXT NOT NULL,
    "idemKey" TEXT NOT NULL,
    "boxKey" TEXT NOT NULL,
    "fromAddr" TEXT NOT NULL,
    "toAddr" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENDING',
    "error" TEXT,
    "sentById" TEXT NOT NULL,
    "sentByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailboxReply_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MailboxReply_idemKey_key" ON "MailboxReply"("idemKey");
CREATE INDEX "MailboxReply_sentById_idx" ON "MailboxReply"("sentById");
CREATE UNIQUE INDEX "TeamMailbox_address_key" ON "TeamMailbox"("address");
CREATE UNIQUE INDEX "TeamMailboxAccess_mailboxId_userId_key" ON "TeamMailboxAccess"("mailboxId", "userId");
CREATE INDEX "TeamMailboxAccess_userId_idx" ON "TeamMailboxAccess"("userId");

ALTER TABLE "TeamMailboxAccess" ADD CONSTRAINT "TeamMailboxAccess_mailboxId_fkey" FOREIGN KEY ("mailboxId") REFERENCES "TeamMailbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeamMailboxAccess" ADD CONSTRAINT "TeamMailboxAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
