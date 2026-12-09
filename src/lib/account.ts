/**
 * Pure rules for the user's own account (no DB/Next imports, see
 * __tests__/account.test.ts). Used by /api/account/*.
 */
import { validatePassword } from "./credentials";

export type PasswordChange = { current: string; next: string };
export type PasswordChangeCheck = { ok: true; value: PasswordChange } | { ok: false; error: string };

/**
 * Validates `{ current, next }` for "change my password". The current password
 * is only checked for presence here (the route verifies it against the hash);
 * the new one follows the same rules as everywhere else and must differ.
 */
export function checkPasswordChange(body: unknown): PasswordChangeCheck {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid JSON body" };
  const { current, next } = body as Record<string, unknown>;
  if (typeof current !== "string" || current.length === 0) {
    return { ok: false, error: "Current password required" };
  }
  const p = validatePassword(next);
  if (!p.ok) return { ok: false, error: p.error.replace(/^password required$/, "New password required") };
  if (p.value === current) {
    return { ok: false, error: "New password must differ from the current one" };
  }
  return { ok: true, value: { current, next: p.value } };
}
