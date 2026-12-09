-- Account settings (/account): new columns on "User" and password reset links.

-- Bumped on password change / "sign out everywhere"; sessions (JWTs) carrying
-- an older value are rejected. Existing tokens have no value and count as 0,
-- so nobody is logged out by this migration.
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- Notification kinds the user switched off. Empty = everything on, so
-- existing users keep getting all notifications.
ALTER TABLE "User" ADD COLUMN "mutedNotifications" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Opt-in: due-date reminder already the day before ("due tomorrow").
ALTER TABLE "User" ADD COLUMN "remindDueTomorrow" BOOLEAN NOT NULL DEFAULT false;

-- Personal UI preferences (see src/lib/user-prefs.ts); NULL = previous
-- behaviour (theme from the browser's localStorage, dashboard as start page).
ALTER TABLE "User" ADD COLUMN "theme" TEXT;
ALTER TABLE "User" ADD COLUMN "startPage" TEXT;

-- One-time password reset links (admin → user); only the token hash is stored.
CREATE TABLE "PasswordReset" (
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdBy" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordReset_pkey" PRIMARY KEY ("tokenHash")
);

CREATE INDEX "PasswordReset_userId_idx" ON "PasswordReset"("userId");

ALTER TABLE "PasswordReset" ADD CONSTRAINT "PasswordReset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
