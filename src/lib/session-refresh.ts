// Pure helper for keeping JWT session claims in sync with the database.
// No DB/Next imports so it can be unit-tested (see __tests__/session-refresh.test.ts).

/** The subset of the User row that ends up in the session token. */
export interface SessionUserState {
  id:          string;
  username:    string;
  role:        string;
  permissions: string[];
  /** Missing = not checked (callers that don't load it). */
  sessionVersion?: number;
  /** Personal preferences (see user-prefs.ts); missing = not loaded, claims stay as they are. */
  theme?:     string | null;
  startPage?: string | null;
}

/** Minimal shape of the JWT claims we manage. Other claims are passed through. */
export interface SessionTokenClaims {
  id?:          unknown;
  name?:        unknown;
  role?:        unknown;
  permissions?: unknown;
  /** Session version the token was issued for; absent on old tokens = 0. */
  sv?:          unknown;
  theme?:       unknown;
  startPage?:   unknown;
  [key: string]: unknown;
}

/**
 * Applies the current DB state of the user to an existing token.
 *
 * - `user === null` (user was deleted) → `null`, which makes NextAuth drop the
 *   session, so the user is logged out on the next request.
 * - `user.sessionVersion` differs from the token's `sv` (password changed or
 *   "sign out everywhere") → `null` as well. Tokens without `sv` count as 0.
 * - Otherwise role, permissions and name are overwritten with the DB values,
 *   so a demoted admin loses admin rights immediately instead of at token expiry.
 *   Theme and start page are copied too (when loaded), so a change on one
 *   device shows up on the next request on every other device.
 */
export function applyUserState<T extends SessionTokenClaims>(
  token: T,
  user: SessionUserState | null,
): T | null {
  if (!user) return null;
  if (user.sessionVersion !== undefined && tokenSessionVersion(token) !== user.sessionVersion) return null;
  return {
    ...token,
    id:          user.id,
    name:        user.username,
    role:        user.role,
    permissions: [...user.permissions],
    ...(user.theme     !== undefined && { theme:     user.theme }),
    ...(user.startPage !== undefined && { startPage: user.startPage }),
  };
}

/** The session version a token was issued for (0 for tokens from before versions existed). */
export function tokenSessionVersion(token: SessionTokenClaims): number {
  return typeof token.sv === "number" && Number.isInteger(token.sv) ? token.sv : 0;
}
