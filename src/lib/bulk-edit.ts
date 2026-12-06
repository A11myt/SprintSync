/**
 * bulk-edit.ts
 * Pure helpers for editing priority, assignee, epic or tags of several tasks
 * at once (POST /api/tasks/bulk): payload validation, the per-task diff and
 * the client-side optimistic update. Sprint changes stay in POST /api/tasks/plan
 * (bulk-plan.ts) because they have their own rules (closed sprints).
 * No DB/Next imports.
 */

import type { Task } from "./data";
import { parseTaskIds } from "./bulk-plan";
import { normalizeTag } from "./tags";
import { MAX_TAGS, parseTaskPatch, type Result } from "./validation";

/** Fields that can be changed in bulk. */
export const BULK_FIELDS = ["priority", "assignee", "epic", "addTags", "removeTags"] as const;
export type BulkField = typeof BULK_FIELDS[number];

/**
 * priority/assignee/epic: same semantics as a task PATCH (missing =
 * unchanged, null = clear). addTags/removeTags: tags to add to / remove from
 * every task (case-insensitive), the other tags of each task stay.
 */
export interface BulkEditPatch {
  priority?:   Task["priority"];
  assignee?:   string | null;
  epic?:       string | null;
  addTags?:    string[];
  removeTags?: string[];
}

/** What actually changes on one task: like a PATCH, tags as the full new list. */
export interface BulkEditChanges {
  priority?: Task["priority"];
  assignee?: string | null;
  epic?:     string | null;
  tags?:     string[];
}

export interface BulkEditInput {
  /** Unique, trimmed task ids in request order. */
  ids: string[];
  set: BulkEditPatch;
}

/**
 * Body: `{ ids: string[], set: { priority?, assignee?, epic?, addTags?, removeTags? } }`.
 * `set` must contain at least one of the bulk fields and nothing else, so a
 * typo never turns into a silent no-op. `assignee`/`epic` accept null ("")
 * to clear; `priority` cannot be cleared. `addTags`/`removeTags` must be
 * non-empty string arrays and must not name the same tag.
 */
export function parseBulkEdit(body: unknown): Result<BulkEditInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: ["body must be a JSON object"] };
  }
  const input  = body as Record<string, unknown>;
  const errors: string[] = [];

  const ids = parseTaskIds(input.ids, errors);

  const set: BulkEditPatch = {};
  const raw = input.set;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    errors.push(`set must be an object with ${BULK_FIELDS.join(", ")}`);
  } else {
    const fields = raw as Record<string, unknown>;
    const unknown = Object.keys(fields).filter(k => !(BULK_FIELDS as readonly string[]).includes(k));
    if (unknown.length) errors.push(`set may only contain ${BULK_FIELDS.join(", ")} (got: ${unknown.join(", ")})`);

    const present = BULK_FIELDS.filter(k => fields[k] !== undefined);
    if (present.length === 0 && unknown.length === 0) {
      errors.push(`set must contain at least one of: ${BULK_FIELDS.join(", ")}`);
    }
    if (fields.priority === null) errors.push("set.priority cannot be cleared");

    const scalar = present.filter(k => k !== "addTags" && k !== "removeTags");
    const patch  = parseTaskPatch(Object.fromEntries(scalar.map(k => [k, fields[k]])));
    if (!patch.ok) errors.push(...patch.errors.map(e => `set.${e}`));
    else {
      if (patch.value.priority !== undefined) set.priority = patch.value.priority;
      if (patch.value.assignee !== undefined) set.assignee = patch.value.assignee;
      if (patch.value.epic     !== undefined) set.epic     = patch.value.epic;
    }

    for (const key of ["addTags", "removeTags"] as const) {
      if (fields[key] === undefined) continue;
      const tags = parseTagList(fields[key]);
      if (typeof tags === "string") errors.push(`set.${key} ${tags}`);
      else set[key] = tags;
    }
    if (set.addTags && set.removeTags) {
      const removed = new Set(set.removeTags.map(normalizeTag));
      const both    = set.addTags.filter(t => removed.has(normalizeTag(t)));
      if (both.length) errors.push(`set.addTags and set.removeTags both contain: ${both.join(", ")}`);
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true, value: { ids, set } };
}

/** Trimmed, case-insensitively unique tags, or an error message. */
function parseTagList(v: unknown): string[] | string {
  if (!Array.isArray(v) || !v.every(t => typeof t === "string")) return "must be an array of strings";
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of v as string[]) {
    const tag = raw.trim();
    const key = normalizeTag(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  if (out.length === 0)       return "must contain at least one tag";
  if (out.length > MAX_TAGS)  return `must have at most ${MAX_TAGS} entries`;
  return out;
}

/**
 * New tag list of a task: `remove` dropped (case-insensitive), then each tag
 * of `add` appended unless the task already has it in any spelling. Order of
 * the existing tags is kept.
 */
export function editTagList(
  tags: readonly string[] | null | undefined,
  add: readonly string[] = [],
  remove: readonly string[] = [],
): string[] {
  const drop = new Set(remove.map(normalizeTag));
  const out  = (tags ?? []).filter(t => !drop.has(normalizeTag(t)));
  const have = new Set(out.map(normalizeTag));
  for (const tag of add) {
    const key = normalizeTag(tag);
    if (key && !have.has(key)) { have.add(key); out.push(tag); }
  }
  return out;
}

type BulkTarget = Pick<Task, "priority" | "assignee" | "epic"> & { tags?: string[] };

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((t, i) => t === b[i]);

/** What `set` actually changes on `task`; empty object = nothing to do. */
export function bulkEditChanges(task: BulkTarget, set: BulkEditPatch): BulkEditChanges {
  const out: BulkEditChanges = {};
  if (set.priority !== undefined && set.priority !== task.priority)               out.priority = set.priority;
  if (set.assignee !== undefined && (set.assignee ?? null) !== (task.assignee ?? null)) out.assignee = set.assignee;
  if (set.epic     !== undefined && (set.epic ?? null)     !== (task.epic ?? null))     out.epic     = set.epic;
  if (set.addTags || set.removeTags) {
    const tags = editTagList(task.tags, set.addTags, set.removeTags);
    if (!sameList(tags, task.tags ?? [])) out.tags = tags;
  }
  return out;
}

/** Client-side optimistic update (null → field removed, like the API returns it). */
export function applyBulkEdit<T extends BulkTarget>(task: T, set: BulkEditPatch): T {
  const next = { ...task };
  if (set.priority !== undefined) next.priority = set.priority;
  if (set.assignee !== undefined) next.assignee = set.assignee ?? undefined;
  if (set.epic     !== undefined) next.epic     = set.epic ?? undefined;
  if (set.addTags || set.removeTags) next.tags  = editTagList(task.tags, set.addTags, set.removeTags);
  return next;
}
