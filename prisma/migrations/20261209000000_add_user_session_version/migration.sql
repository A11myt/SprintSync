-- AlterTable: bumped on password change / "sign out everywhere"; sessions
-- (JWTs) carrying an older value are rejected. Existing tokens have no value
-- and count as 0, so nobody is logged out by this migration.
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
