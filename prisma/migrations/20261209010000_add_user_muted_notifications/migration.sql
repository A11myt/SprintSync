-- AlterTable: notification kinds the user switched off (Account → Notifications).
-- Empty = everything on, so existing users keep getting all notifications.
ALTER TABLE "User" ADD COLUMN "mutedNotifications" TEXT[] DEFAULT ARRAY[]::TEXT[];
