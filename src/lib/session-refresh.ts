// Pure helper for keeping JWT session claims in sync with the database.
// No DB/Next imports so it can be unit-tested (see __tests__/session-refresh.test.ts).

/** The subset of the User row that ends up in the session token. */
export interface SessionUserState {
  id:          string;
  username:    string;
  role:        string;
  permissions: string[];
}

/** Minimal shape of the JWT claims we manage. Other claims are passed through. */
export interface SessionTokenClaims {
  id?:          unknown;
  name?:        unknown;
  role?:        unknown;
  permissions?: unknown;
  [key: string]: unknown;
}

/**
 * Applies the current DB state of the user to an existing token.
 *
 * - `user === null` (user was deleted) → `null`, which makes NextAuth drop the
 *   session, so the user is logged out on the next request.
 * - Otherwise role, permissions and name are overwritten with the DB values,
 *   so a demoted admin loses admin rights immediately instead of at token expiry.
 */
export function applyUserState<T extends SessionTokenClaims>(
  token: T,
  user: SessionUserState | null,
): T | null {
  if (!user) return null;
  return {
    ...token,
    id:          user.id,
    name:        user.username,
    role:        user.role,
    permissions: [...user.permissions],
  };
}
