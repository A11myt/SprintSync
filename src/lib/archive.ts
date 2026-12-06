// Pure helpers for the archive view (no DB/Next imports).

/** Minimal task shape needed to decide where a restored task goes. */
export interface ArchivedPlacement {
  status: string;
  sprint?: string | null;
}

/**
 * Where a restored task lands. Tasks whose sprint still exists and is not
 * closed go back exactly where they were. Tasks of a closed (or deleted)
 * sprint go back to the backlog without sprint so they can be planned again –
 * otherwise they would be invisible on board and backlog (closed sprints are
 * hidden, and the backlog only lists status "backlog").
 *
 * Returns the patch to apply (empty = unchanged).
 */
export function restorePlacement(
  task: ArchivedPlacement,
  sprintStatus: string | null | undefined,
): { status?: "backlog"; sprint?: null } {
  if (!task.sprint) return {};
  if (sprintStatus && sprintStatus !== "closed") return {};
  return { status: "backlog", sprint: null };
}

/**
 * Text filter for the archive list: every whitespace-separated term must
 * occur (case-insensitively) in the title, a tag ("#ui" or "ui") or the
 * assignee.
 */
export function matchesArchiveQuery(
  task: { title: string; tags?: readonly string[] | null; assignee?: string | null },
  query: string,
): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [
    task.title,
    ...(task.tags ?? []).map(t => `#${t}`),
    task.assignee ? `@${task.assignee}` : "",
  ].join(" ").toLowerCase();
  return terms.every(term => haystack.includes(term));
}

/**
 * Status line after restoring several tasks, e.g.
 * "3 tasks restored – 1 went to the backlog (sprint closed)."
 */
export function restoreSummary(restored: number, toBacklog: number): string {
  const head = `${restored} task${restored === 1 ? "" : "s"} restored`;
  if (toBacklog <= 0) return `${head}.`;
  if (toBacklog >= restored) {
    return `${head} to the backlog (sprint closed).`;
  }
  return `${head} – ${toBacklog} went to the backlog (sprint closed).`;
}
