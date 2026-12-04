/**
 * activity.ts
 * Pure helpers for the task activity log (TaskEvent rows): which fields are
 * tracked, how values are stored, and which events a change produces.
 * No DB/Next imports so it can be unit-tested directly.
 *
 * One event per changed field. Values are stored as strings:
 * - `null` = empty / unset
 * - tags as JSON array, estimate as decimal string, archived as "true"/"false"
 * - body changes are recorded without old/new text (keeps the table small)
 */

export const TRACKED_FIELDS = [
  "title", "status", "priority", "epic", "sprint",
  "assignee", "tags", "estimate", "due", "body", "archived",
] as const;

export type TrackedField = (typeof TRACKED_FIELDS)[number];

/** `created` marks the first event of a task; everything before it did not exist. */
export type EventField = TrackedField | "created";

/** Actor name used for changes that arrive through the Obsidian sync API. */
export const SYNC_ACTOR = "obsidian-sync";

/** The tracked state of a task, independent of DB column names. */
export interface TaskSnapshot {
  title:     string;
  status:    string;
  priority:  string;
  epic:      string | null;
  sprint:    string | null;
  assignee:  string | null;
  tags:      string[];
  estimate:  number | null;
  due:       string | null;
  body:      string;
  archived:  boolean;
}

/** A TaskEvent row as written to the DB (id/createdAt are set by the DB). */
export interface EventDraft {
  taskId:    string;
  actor:     string | null;
  field:     EventField;
  fromValue: string | null;
  toValue:   string | null;
}

/** Minimal shape of a Prisma `Task` row needed to build a snapshot. */
export interface TaskRowLike {
  title:     string;
  status:    string;
  priority:  string;
  epicId?:   string | null;
  sprintId?: string | null;
  assignee?: string | null;
  tags?:     string[] | null;
  estimate?: number | null;
  due?:      string | null;
  body?:     string | null;
  archived?: boolean | null;
}

export function snapshotFromRow(row: TaskRowLike): TaskSnapshot {
  return {
    title:    row.title,
    status:   row.status,
    priority: row.priority,
    epic:     row.epicId   ?? null,
    sprint:   row.sprintId ?? null,
    assignee: row.assignee ?? null,
    tags:     row.tags     ?? [],
    estimate: row.estimate ?? null,
    due:      row.due      ?? null,
    body:     row.body     ?? "",
    archived: row.archived ?? false,
  };
}

/** Stored string form of a field value (see module comment). */
export function encodeValue(field: TrackedField, snap: TaskSnapshot): string | null {
  switch (field) {
    case "tags":     return snap.tags.length ? JSON.stringify(snap.tags) : null;
    case "estimate": return snap.estimate === null ? null : String(snap.estimate);
    case "archived": return snap.archived ? "true" : "false";
    case "body":     return null;
    default: {
      const v = snap[field];
      return v === null || v === "" ? null : v;
    }
  }
}

function sameValue(field: TrackedField, a: TaskSnapshot, b: TaskSnapshot): boolean {
  switch (field) {
    case "tags": return a.tags.length === b.tags.length && a.tags.every((t, i) => t === b.tags[i]);
    case "body": return a.body === b.body;
    default:     return encodeValue(field, a) === encodeValue(field, b);
  }
}

/** Events for every tracked field that differs between `before` and `after`. */
export function diffTask(
  taskId: string,
  before: TaskSnapshot,
  after:  TaskSnapshot,
  actor:  string | null | undefined,
): EventDraft[] {
  return TRACKED_FIELDS
    .filter(field => !sameValue(field, before, after))
    .map(field => ({
      taskId,
      actor:     actor ?? null,
      field,
      fromValue: encodeValue(field, before),
      toValue:   encodeValue(field, after),
    }));
}

/**
 * The event for a newly created task. The initial state is not stored as
 * separate events: replaying backwards from the current state reconstructs it.
 */
export function creationEvent(taskId: string, actor: string | null | undefined): EventDraft {
  return { taskId, actor: actor ?? null, field: "created", fromValue: null, toValue: null };
}
