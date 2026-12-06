/**
 * backlog-plan.ts
 * Pure helpers for planning backlog tasks into sprints: the sprint filter,
 * which sprints a task can be planned into, and the planned points of a
 * sprint (same rule as the Sprints page: every non-archived task in it).
 * No DB/Next imports.
 */

import type { Task, Sprint } from "./data";

/** Sprint filter value meaning "tasks without a sprint". "" means no filter. */
export const NO_SPRINT = "__none__";

export function matchesSprintFilter(task: Pick<Task, "sprint">, filter: string): boolean {
  if (!filter)             return true;
  if (filter === NO_SPRINT) return !task.sprint;
  return task.sprint === filter;
}

const STATUS_ORDER: Record<Sprint["status"], number> = { active: 0, planned: 1, closed: 2 };

/**
 * Sprints a task can be planned into: active first, then planned ones by
 * start date (undated last), title as tie-breaker. Closed sprints are left out.
 */
export function plannableSprints<S extends Pick<Sprint, "id" | "title" | "status" | "startDate">>(
  sprints: readonly S[],
): S[] {
  return sprints
    .filter(s => s.status !== "closed")
    .slice()
    .sort((a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      (a.startDate || "￿").localeCompare(b.startDate || "￿") ||
      a.title.localeCompare(b.title));
}

/** Sum of estimates of all given tasks in `sprintId` (tasks without estimate count 0). */
export function plannedPoints(tasks: readonly Pick<Task, "sprint" | "estimate">[], sprintId: string): number {
  return tasks.reduce((sum, t) => sum + (t.sprint === sprintId ? t.estimate ?? 0 : 0), 0);
}
