// Pure permission helpers (no DB/Next imports).

/** Minimal user shape as found in `session.user`. */
export interface PermissionUser {
  role?: string | null;
  permissions?: readonly string[] | null;
}

/**
 * Right to archive/restore tasks and delete sprints: admins and users with
 * the "canDelete" permission.
 */
export function canDelete(user: PermissionUser | null | undefined): boolean {
  if (!user) return false;
  return user.role === "admin" || (user.permissions ?? []).includes("canDelete");
}
