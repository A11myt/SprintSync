/**
 * One-time password reset links (pure, no DB/Next imports; see
 * __tests__/password-reset.test.ts). An admin creates a link for a user,
 * the user opens /reset/<token> and sets a new password; that ends all
 * their sessions. Only the SHA-256 of the token is stored.
 */
import crypto from "node:crypto";

/** How long a reset link stays valid. */
export const RESET_LINK_TTL_MS = 24 * 60 * 60 * 1000;

/** 32 random bytes as hex – the token is the only secret in the link. */
export function newResetToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString("hex");
  return { token, tokenHash: hashResetToken(token) };
}

export function hashResetToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Path segment check before touching the DB: exactly 64 lowercase hex chars. */
export function isResetToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** True while the link can still be used. */
export function isResetUsable(
  reset: { expiresAt: Date; usedAt: Date | null } | null,
  now: Date = new Date(),
): boolean {
  return !!reset && !reset.usedAt && reset.expiresAt > now;
}
