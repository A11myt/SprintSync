/**
 * bulk-edit.ts
 * Pure helpers for editing priority, assignee or epic of several tasks at
 * once (POST /api/tasks/bulk): payload validation, the per-task diff and the
 * client-side optimistic update. Sprint changes stay in POST /api/tasks/plan
 * (bulk-plan.ts) because they have their own rules (closed sprints).
 * No DB/Next imports.
 */

import type { Task } from "./data";
import { MAX_BULK_TASKS } from "./bulk-plan";
import { parseTaskPatch, type Result } from "./validation";

/** Fields that can be changed in bulk. */
export const BULK_FIELDS = ["priority", "assignee", "epic"] as const;
export type BulkField = typeof BULK_FIELDS[number];

/** Same semantics as a task PATCH: missing = unchanged, null = clear. */
export interface BulkEditPatch {
  priority?: Task["priority"];
  assignee?: string | null;
  epic?:     string | null;
}

export interface BulkEditInput {
  /** Unique, trimmed task ids in request order. */
  ids: string[];
  set: BulkEditPatch;
}

/**
 * Body: `{ ids: string[], set: { priority?, assignee?, epic? } }`.
 * `set` must contain at least one of the bulk fields and nothing else, so a
 * typo never turns into a silent no-op. `assignee`/`epic` accept null ("")
 * to clear; `priority` cannot be cleared.
 */
export function parseBulkEdit(body: unknown): Result<BulkEditInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: ["body must be a JSON object"] };
  }
  const input  = body as Record<string, unknown>;
  const errors: string[] = [];

  let ids: string[] = [];
  if (!Array.isArray(input.ids) || !input.ids.every(id => typeof id === "string" && id.trim())) {
    errors.push("ids must be an array of non-empty strings");
  } else {
    ids = [...new Set((input.ids as string[]).map(id => id.trim()))];
    if (ids.length === 0)            errors.push("ids must not be empty");
    if (ids.length > MAX_BULK_TASKS) errors.push(`ids must have at most ${MAX_BULK_TASKS} entries`);
  }

  const set: BulkEditPatch = {};
  const raw = input.set;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    errors.push("set must be an object with priority, assignee and/or epic");
  } else {
    const fields = raw as Record<string, unknown>;
    const unknown = Object.keys(fields).filter(k => !(BULK_FIELDS as readonly string[]).includes(k));
    if (unknown.length) errors.push(`set may only contain ${BULK_FIELDS.join(", ")} (got: ${unknown.join(", ")})`);

    const present = BULK_FIELDS.filter(k => fields[k] !== undefined);
    if (present.length === 0 && unknown.length === 0) {
      errors.push(`set must contain at least one of: ${BULK_FIELDS.join(", ")}`);
    }
    if (fields.priority === null) errors.push("set.priority cannot be cleared");

    const patch = parseTaskPatch(Object.fromEntries(present.map(k => [k, fields[k]])));
    if (!patch.ok) errors.push(...patch.errors.map(e => `set.${e}`));
    else {
      if (patch.value.priority !== undefined) set.priority = patch.value.priority;
      if (patch.value.assignee !== undefined) set.assignee = patch.value.assignee;
      if (patch.value.epic     !== undefined) set.epic     = patch.value.epic;
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true, value: { ids, set } };
}

type BulkTarget = Pick<Task, "priority" | "assignee" | "epic">;

/** The part of `set` that actually changes `task`; empty object = nothing to do. */
export function bulkEditChanges(task: BulkTarget, set: BulkEditPatch): BulkEditPatch {
  const out: BulkEditPatch = {};
  if (set.priority !== undefined && set.priority !== task.priority)               out.priority = set.priority;
  if (set.assignee !== undefined && (set.assignee ?? null) !== (task.assignee ?? null)) out.assignee = set.assignee;
  if (set.epic     !== undefined && (set.epic ?? null)     !== (task.epic ?? null))     out.epic     = set.epic;
  return out;
}

/** Client-side optimistic update (null → field removed, like the API returns it). */
export function applyBulkEdit<T extends BulkTarget>(task: T, set: BulkEditPatch): T {
  const next = { ...task };
  if (set.priority !== undefined) next.priority = set.priority;
  if (set.assignee !== undefined) next.assignee = set.assignee ?? undefined;
  if (set.epic     !== undefined) next.epic     = set.epic ?? undefined;
  return next;
}
