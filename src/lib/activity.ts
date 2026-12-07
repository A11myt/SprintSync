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

import type { ChecklistChange } from "./checklist";

export const TRACKED_FIELDS = [
  "title", "status", "priority", "epic", "sprint",
  "assignee", "tags", "estimate", "due", "body", "archived",
] as const;

export type TrackedField = (typeof TRACKED_FIELDS)[number];

/** `created` marks the first event of a task; everything before it did not exist. */
export type EventField = TrackedField | "created" | ChecklistChange["field"];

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

// ─── Display ──────────────────────────────────────────────────

/** A TaskEvent as returned by the API. */
export interface TaskEventView {
  id:        string;
  taskId:    string;
  actor:     string | null;
  field:     string;
  fromValue: string | null;
  toValue:   string | null;
  created:   string; // ISO timestamp
}

/** Optional id → title lookups so sprint/epic changes read nicely. */
export interface ActivityNames {
  sprints?: Record<string, string>;
  epics?:   Record<string, string>;
}

function fmtTags(v: string | null): string {
  if (!v) return "";
  try {
    const tags = JSON.parse(v);
    return Array.isArray(tags) ? tags.map(t => `#${t}`).join(" ") : v;
  } catch {
    return v;
  }
}

/** One human-readable line for an event, without the actor (e.g. "moved from todo to done"). */
export function describeEvent(ev: Pick<TaskEventView, "field" | "fromValue" | "toValue">, names: ActivityNames = {}): string {
  const { fromValue: from, toValue: to } = ev;
  const name = (map: Record<string, string> | undefined, id: string) => map?.[id] ?? id;

  switch (ev.field) {
    case "created":  return "created the task";
    case "body":     return "updated the description";
    case "archived": return to === "true" ? "archived the task" : "restored the task";
    case "status":   return `moved from ${from ?? "—"} to ${to ?? "—"}`;
    case "title":    return `renamed to “${to ?? ""}”`;
    case "assignee":
      if (!to) return `unassigned @${from ?? "?"}`;
      return from ? `reassigned from @${from} to @${to}` : `assigned to @${to}`;
    case "sprint":
      if (!to) return `removed from sprint ${name(names.sprints, from ?? "?")}`;
      return from
        ? `moved from sprint ${name(names.sprints, from)} to ${name(names.sprints, to)}`
        : `added to sprint ${name(names.sprints, to)}`;
    case "epic":
      return to ? `set epic to ${name(names.epics, to)}` : `removed epic ${name(names.epics, from ?? "?")}`;
    case "estimate":
      if (!to) return "removed the estimate";
      return from ? `changed estimate from ${from} to ${to} pts` : `estimated ${to} pts`;
    case "due":
      return to ? `set due date to ${to}` : "removed the due date";
    case "tags":
      return to ? `set tags to ${fmtTags(to)}` : "removed all tags";
    case "priority": return `changed priority from ${from ?? "—"} to ${to ?? "—"}`;
    case "checklist.check":   return `checked “${to ?? ""}”`;
    case "checklist.uncheck": return `unchecked “${to ?? ""}”`;
    case "checklist.add":     return `added checklist item “${to ?? ""}”`;
    case "checklist.remove":  return `removed checklist item “${from ?? ""}”`;
    case "checklist.rename":  return `renamed checklist item “${from ?? ""}” to “${to ?? ""}”`;
    case "dependency.add":    return `marked as blocked by “${to ?? ""}”`;
    case "dependency.remove": return `removed blocker “${from ?? ""}”`;
    default:         return `changed ${ev.field}`;
  }
}

/** Consecutive events by the same actor within this window form one entry. */
export const GROUP_WINDOW_MS = 60_000;

export interface ActivityEntry {
  key:     string;
  actor:   string | null;
  created: string;   // time of the first event in the group
  lines:   string[];
}

/**
 * Groups events (any order) into timeline entries, newest first. One save in
 * the UI produces several field events at once; they become one entry.
 */
export function groupActivity(events: TaskEventView[], names: ActivityNames = {}): ActivityEntry[] {
  const sorted = [...events].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
  const entries: (ActivityEntry & { last: number })[] = [];
  for (const ev of sorted) {
    const t    = Date.parse(ev.created);
    const prev = entries[entries.length - 1];
    const line = describeEvent(ev, names);
    if (prev && prev.actor === ev.actor && t - prev.last <= GROUP_WINDOW_MS) {
      prev.lines.push(line);
      prev.last = t;
    } else {
      entries.push({ key: ev.id, actor: ev.actor, created: ev.created, lines: [line], last: t });
    }
  }
  return entries.reverse().map(({ last: _last, ...e }) => e);
}
