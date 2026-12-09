-- Account settings (/account), all columns on "User":

-- Bumped on password change / "sign out everywhere"; sessions (JWTs) carrying
-- an older value are rejected. Existing tokens have no value and count as 0,
-- so nobody is logged out by this migration.
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- Notification kinds the user switched off. Empty = everything on, so
-- existing users keep getting all notifications.
ALTER TABLE "User" ADD COLUMN "mutedNotifications" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Opt-in: due-date reminder already the day before ("due tomorrow").
ALTER TABLE "User" ADD COLUMN "remindDueTomorrow" BOOLEAN NOT NULL DEFAULT false;
