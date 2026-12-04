/**
 * Pure validation for usernames and passwords (no DB/Next imports).
 * Used by /api/setup, /api/invites/[token], /api/users and /api/users/[id]
 * so that every way of setting a password enforces the same rules.
 */

export const PASSWORD_MIN_LENGTH = 6;
/** Upper bound keeps PBKDF2 (100k rounds) cheap enough per request. */
export const PASSWORD_MAX_LENGTH = 256;
export const USERNAME_MAX_LENGTH = 64;

export type CredentialCheck = { ok: true; value: string } | { ok: false; error: string };

export function validateUsername(input: unknown): CredentialCheck {
  if (typeof input !== "string") return { ok: false, error: "username required" };
  const value = input.trim();
  if (!value) return { ok: false, error: "username required" };
  if (value.length > USERNAME_MAX_LENGTH) {
    return { ok: false, error: `Username must be at most ${USERNAME_MAX_LENGTH} characters` };
  }
  // Usernames are referenced as plain strings in tasks, comments and the
  // Obsidian vault – control characters would break those references.
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return { ok: false, error: "Username contains invalid characters" };
  }
  return { ok: true, value };
}

export function validatePassword(input: unknown): CredentialCheck {
  if (typeof input !== "string" || input.length === 0) {
    return { ok: false, error: "password required" };
  }
  if (input.length < PASSWORD_MIN_LENGTH) {
    return { ok: false, error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters` };
  }
  if (input.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, error: `Password must be at most ${PASSWORD_MAX_LENGTH} characters` };
  }
  return { ok: true, value: input };
}

// ─── Last-admin protection ────────────────────────────────────

export type UserChange = { kind: "delete" } | { kind: "role"; role: string };

/**
 * True when applying `change` to a user with `currentRole` would leave the
 * instance without any admin. `adminCount` is the number of admins *before*
 * the change (including the target if it is an admin).
 */
export function removesLastAdmin(currentRole: string, change: UserChange, adminCount: number): boolean {
  if (currentRole !== "admin") return false;
  const losesAdmin = change.kind === "delete" || change.role !== "admin";
  return losesAdmin && adminCount <= 1;
}
