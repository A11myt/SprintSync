/**
 * bulk-plan.ts
 * Pure helpers for planning several backlog tasks into a sprint at once:
 * payload validation for POST /api/tasks/plan, the rule which targets are
 * allowed, and selection helpers for the backlog table. No DB/Next imports.
 */

import type { Sprint } from "./data";
import type { Result } from "./validation";

/** Upper bound per request – keeps the single transaction short. */
export const MAX_BULK_TASKS = 200;

export interface BulkPlanInput {
  /** Unique, trimmed task ids in request order. */
  ids:    string[];
  /** Target sprint id, or null to take the tasks out of their sprint. */
  sprint: string | null;
}

/**
 * Validates the `ids` field shared by all bulk endpoints: a non-empty array
 * of non-empty strings, at most MAX_BULK_TASKS. Returns the trimmed, unique
 * ids in request order; problems are appended to `errors`.
 */
export function parseTaskIds(raw: unknown, errors: string[]): string[] {
  if (!Array.isArray(raw) || !raw.every(id => typeof id === "string" && id.trim())) {
    errors.push("ids must be an array of non-empty strings");
    return [];
  }
  const ids = [...new Set((raw as string[]).map(id => id.trim()))];
  if (ids.length === 0)            errors.push("ids must not be empty");
  if (ids.length > MAX_BULK_TASKS) errors.push(`ids must have at most ${MAX_BULK_TASKS} entries`);
  return ids;
}

/**
 * Body: `{ ids: string[], sprint: string | null }`. `sprint` must be present
 * (null/"" = remove from sprint) so a forgotten key never clears sprints.
 */
export function parseBulkPlan(body: unknown): Result<BulkPlanInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: ["body must be a JSON object"] };
  }
  const input  = body as Record<string, unknown>;
  const errors: string[] = [];

  const ids = parseTaskIds(input.ids, errors);

  let sprint: string | null = null;
  if (!("sprint" in input) || input.sprint === undefined) {
    errors.push("sprint is required (use null to remove tasks from their sprint)");
  } else if (input.sprint !== null && input.sprint !== "") {
    if (typeof input.sprint !== "string" || !input.sprint.trim()) {
      errors.push("sprint must be a sprint id or null");
    } else {
      sprint = input.sprint.trim();
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true, value: { ids, sprint } };
}

/** Body of POST /api/tasks/archive and /api/tasks/restore: `{ ids: string[] }`. */
export function parseBulkIds(body: unknown): Result<{ ids: string[] }> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: ["body must be a JSON object"] };
  }
  const errors: string[] = [];
  const ids = parseTaskIds((body as Record<string, unknown>).ids, errors);
  return errors.length ? { ok: false, errors } : { ok: true, value: { ids } };
}

/** Why a sprint cannot receive tasks, or null if it can. */
export function bulkPlanBlocker(status: Sprint["status"]): string | null {
  return status === "closed" ? "Cannot plan tasks into a closed sprint" : null;
}

// ─── Selection (backlog table) ────────────────────────────────

/** Returns a new set with `id` added or removed. */
export function toggleSelected(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/**
 * Keeps only ids that are still visible (filters changed, task left the
 * backlog). Returns the same set if nothing changed, so React can bail out.
 */
export function pruneSelected(selected: ReadonlySet<string>, visibleIds: readonly string[]): ReadonlySet<string> {
  const visible = new Set(visibleIds);
  for (const id of selected) {
    if (!visible.has(id)) return new Set([...selected].filter(i => visible.has(i)));
  }
  return selected;
}

/** "all" if every visible id is selected, "some" if at least one, else "none". */
export function selectionState(selected: ReadonlySet<string>, visibleIds: readonly string[]): "all" | "some" | "none" {
  const count = visibleIds.filter(id => selected.has(id)).length;
  if (count === 0) return "none";
  return count === visibleIds.length ? "all" : "some";
}
