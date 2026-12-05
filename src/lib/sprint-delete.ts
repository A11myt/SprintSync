// Pure rules for deleting a sprint (no DB/Next imports).

/**
 * Why a sprint may not be deleted, or null if it may.
 *
 * Only *planned* sprints can be deleted (e.g. created by mistake or never
 * started). Active sprints must be closed first; closed sprints carry the
 * sprint report and velocity history and therefore stay.
 */
export function sprintDeleteBlocker(status: string): string | null {
  if (status === "planned") return null;
  if (status === "active") return "Active sprints cannot be deleted – close the sprint instead";
  return "Closed sprints cannot be deleted – they hold the sprint report and velocity history";
}

/**
 * Patch for a task whose sprint is deleted: it leaves the sprint and, unless
 * already done or archived, goes back to the backlog so it can be planned
 * again (the backlog view only lists status "backlog").
 */
export function detachFromDeletedSprint(
  task: { status: string; archived?: boolean },
): { sprint: null; status?: "backlog" } {
  if (task.archived || task.status === "done") return { sprint: null };
  return { sprint: null, status: "backlog" };
}
