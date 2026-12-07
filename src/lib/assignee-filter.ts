// Pure helpers for the board/backlog assignee filter (no DB/Next imports).
//
// Filter values (persisted in a cookie per page):
//   ""             → everyone
//   ASSIGNEE_ME    → the signed-in user (stored as a token, so the cookie keeps
//                    meaning "me" even if someone else logs in on that browser)
//   ASSIGNEE_NONE  → tasks without assignee
//   "<username>"   → that user

export const ASSIGNEE_ME = "__me__";
export const ASSIGNEE_NONE = "__unassigned__";

/** True if the task passes the assignee filter. */
export function matchesAssignee(
  task: { assignee?: string | null },
  filter: string,
  currentUser: string | null | undefined,
): boolean {
  if (!filter) return true;
  const assignee = task.assignee?.trim() || "";
  if (filter === ASSIGNEE_NONE) return assignee === "";
  // Without a known user "me" matches nothing rather than everything.
  if (filter === ASSIGNEE_ME) return !!currentUser && assignee === currentUser;
  return assignee === filter;
}

/**
 * Usernames for the filter dropdown: known users plus assignees that are
 * no longer in the user list (assignees are plain strings, not FKs) and a
 * persisted filter value that would otherwise have no option. Deduplicated,
 * sorted case-insensitively. The current user is left out because "Me"
 * already covers them.
 */
export function assigneeOptions(
  users: readonly string[],
  tasks: ReadonlyArray<{ assignee?: string | null }>,
  currentUser: string | null | undefined,
  filter = "",
): string[] {
  const names = new Set<string>();
  for (const u of users) if (u.trim()) names.add(u.trim());
  for (const t of tasks) if (t.assignee?.trim()) names.add(t.assignee.trim());
  if (filter && filter !== ASSIGNEE_ME && filter !== ASSIGNEE_NONE) names.add(filter);
  if (currentUser) names.delete(currentUser);
  return [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/**
 * Filter value for a click on an "@assignee" chip: toggles between that
 * person and "everyone". Clicking yourself selects "Me".
 */
export function toggleAssigneeFilter(
  current: string,
  assignee: string,
  currentUser: string | null | undefined,
): string {
  const next = currentUser && assignee === currentUser ? ASSIGNEE_ME : assignee;
  const active = current === next || (current === ASSIGNEE_ME && !!currentUser && assignee === currentUser);
  return active ? "" : next;
}
