-- AlterTable: nullable, old rows keep NULL and are classified from their text.
ALTER TABLE "Notification" ADD COLUMN "kind" TEXT;

-- CreateIndex: list/paging and unread count per recipient.
CREATE INDEX "Notification_recipient_createdAt_idx" ON "Notification"("recipient", "createdAt");
