/**
 * validation.ts
 * Pure request-payload validation for tasks, sprints, epics and the Obsidian
 * sync endpoint. No DB/Next imports so it can be unit-tested directly.
 *
 * Conventions (see CLAUDE.md):
 * - Create: missing optional fields get their defaults.
 * - Patch:  missing / `undefined` = unchanged, `null` = clear (only for
 *           clearable fields), anything else is validated.
 */

import type { BoardSettings, Epic, Priority, Sprint, Task, TaskPatch, TaskStatus } from "./data";

// ─── Allowed values ───────────────────────────────────────────

export const TASK_STATUSES   = ["backlog", "todo", "in-progress", "review", "done"] as const satisfies readonly TaskStatus[];
export const PRIORITIES      = ["low", "medium", "high", "urgent"] as const satisfies readonly Priority[];
export const SPRINT_STATUSES = ["planned", "active", "closed"] as const satisfies readonly Sprint["status"][];
export const EPIC_STATUSES   = ["active", "done"] as const satisfies readonly Epic["status"][];

export const MAX_TITLE_LENGTH = 300;
export const MAX_ESTIMATE     = 1000;
export const MAX_TAGS         = 50;

// ─── Result type ──────────────────────────────────────────────

export type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export type TaskCreateInput   = Omit<Task, "id" | "created" | "updated" | "createdBy">;
export type SprintCreateInput = Omit<Sprint, "id" | "tasks" | "createdBy">;
export type SprintPatch       = Partial<SprintCreateInput>;
export type EpicCreateInput   = Omit<Epic, "id">;
export type EpicPatch         = Partial<EpicCreateInput>;

// ─── Primitive checks ─────────────────────────────────────────

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX_RE  = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** True for a real calendar date in `YYYY-MM-DD` form (as produced by `<input type="date">`). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Small helper that validates one field at a time and collects errors.
 * `prefix` is prepended to field names in messages (e.g. "tasks[3].").
 */
class Fields {
  errors: string[] = [];
  constructor(private input: Record<string, unknown>, private prefix = "") {}

  has(key: string): boolean {
    return this.input[key] !== undefined;
  }

  private fail(key: string, msg: string) {
    this.errors.push(`${this.prefix}${key} ${msg}`);
    return undefined;
  }

  title(key = "title"): string | undefined {
    const v = this.input[key];
    if (typeof v !== "string" || !v.trim()) return this.fail(key, "is required");
    const t = v.trim();
    if (t.length > MAX_TITLE_LENGTH) return this.fail(key, `must be at most ${MAX_TITLE_LENGTH} characters`);
    return t;
  }

  text(key: string): string | undefined {
    const v = this.input[key];
    if (typeof v !== "string") return this.fail(key, "must be a string");
    return v;
  }

  oneOf<T extends string>(key: string, allowed: readonly T[]): T | undefined {
    const v = this.input[key];
    if (typeof v !== "string" || !allowed.includes(v as T)) {
      return this.fail(key, `must be one of: ${allowed.join(", ")}`);
    }
    return v as T;
  }

  /** Non-empty string reference (user name, epic/sprint id). */
  ref(key: string): string | undefined {
    const v = this.input[key];
    if (typeof v !== "string" || !v.trim()) return this.fail(key, "must be a non-empty string");
    return v.trim();
  }

  /** List of task ids (non-empty strings, at most 100 chars each), trimmed. */
  idList(key: string): string[] | undefined {
    const v = this.input[key];
    const ok = Array.isArray(v) && v.every(id => typeof id === "string" && id.trim() && id.trim().length <= 100);
    return ok ? (v as string[]).map(id => id.trim()) : this.fail(key, "must be a list of task ids");
  }

  estimate(key = "estimate"): number | undefined {
    const v = this.input[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > MAX_ESTIMATE) {
      return this.fail(key, `must be a whole number between 0 and ${MAX_ESTIMATE}`);
    }
    return v;
  }

  date(key: string): string | undefined {
    const v = this.input[key];
    if (!isIsoDate(v)) return this.fail(key, "must be a date in YYYY-MM-DD format");
    return v;
  }

  /** Date or empty string (sprint start/end dates are stored as "" when unset). */
  optionalDate(key: string): string | undefined {
    const v = this.input[key];
    if (v === "" || v === null) return "";
    return this.date(key);
  }

  tags(key = "tags"): string[] | undefined {
    const v = this.input[key];
    if (!Array.isArray(v) || !v.every(t => typeof t === "string")) {
      return this.fail(key, "must be an array of strings");
    }
    if (v.length > MAX_TAGS) return this.fail(key, `must have at most ${MAX_TAGS} entries`);
    return [...new Set(v.map(t => t.trim()).filter(Boolean))];
  }

  color(key = "color"): string | undefined {
    const v = this.input[key];
    if (typeof v !== "string" || !HEX_RE.test(v)) return this.fail(key, "must be a hex color like #5a8fd4");
    return v;
  }

  boolean(key: string): boolean | undefined {
    const v = this.input[key];
    if (typeof v !== "boolean") return this.fail(key, "must be true or false");
    return v;
  }

  /** Clearable optional field: `null`/missing → cleared, otherwise checked. */
  clearable<T>(key: string, check: (key: string) => T | undefined): T | null {
    const v = this.input[key];
    if (v === undefined || v === null || v === "") return null;
    return check.call(this, key) ?? null;
  }

  result<T>(value: T): Result<T> {
    return this.errors.length ? { ok: false, errors: this.errors } : { ok: true, value };
  }
}

function notAnObject<T>(): Result<T> {
  return { ok: false, errors: ["body must be a JSON object"] };
}

// ─── Tasks ────────────────────────────────────────────────────

export function parseTaskCreate(body: unknown): Result<TaskCreateInput> {
  if (!isPlainObject(body)) return notAnObject();
  const f = new Fields(body);
  const value: TaskCreateInput = {
    title:    f.title() ?? "",
    status:   f.has("status")   ? f.oneOf("status", TASK_STATUSES) ?? "backlog" : "backlog",
    priority: f.has("priority") ? f.oneOf("priority", PRIORITIES) ?? "medium"   : "medium",
    epic:     f.clearable("epic",     f.ref)      ?? undefined,
    sprint:   f.clearable("sprint",   f.ref)      ?? undefined,
    assignee: f.clearable("assignee", f.ref)      ?? undefined,
    estimate: f.clearable("estimate", f.estimate) ?? undefined,
    due:      f.clearable("due",      f.date)     ?? undefined,
    tags:     f.has("tags") && body.tags !== null ? f.tags() ?? [] : [],
    body:     f.has("body") && body.body !== null ? f.text("body") ?? "" : "",
  };
  return f.result(value);
}

export function parseTaskPatch(body: unknown): Result<TaskPatch> {
  if (!isPlainObject(body)) return notAnObject();
  const f = new Fields(body);
  const patch: TaskPatch = {};
  if (f.has("title"))    patch.title    = f.title();
  if (f.has("status"))   patch.status   = f.oneOf("status", TASK_STATUSES);
  if (f.has("priority")) patch.priority = f.oneOf("priority", PRIORITIES);
  if (f.has("tags"))     patch.tags     = f.tags();
  if (f.has("body"))     patch.body     = f.text("body");
  if (f.has("epic"))     patch.epic     = f.clearable("epic",     f.ref);
  if (f.has("sprint"))   patch.sprint   = f.clearable("sprint",   f.ref);
  if (f.has("assignee")) patch.assignee = f.clearable("assignee", f.ref);
  if (f.has("estimate")) patch.estimate = f.clearable("estimate", f.estimate);
  if (f.has("due"))      patch.due      = f.clearable("due",      f.date);
  return f.result(patch);
}

// ─── Sprints ──────────────────────────────────────────────────

function checkDateOrder(f: Fields, start?: string, end?: string) {
  if (start && end && end < start) f.errors.push("endDate must not be before startDate");
}

export function parseSprintCreate(body: unknown): Result<SprintCreateInput> {
  if (!isPlainObject(body)) return notAnObject();
  const f = new Fields(body);
  const value: SprintCreateInput = {
    title:     f.title() ?? "",
    goal:      f.has("goal") && body.goal !== null ? f.text("goal") ?? "" : "",
    startDate: f.has("startDate") ? f.optionalDate("startDate") ?? "" : "",
    endDate:   f.has("endDate")   ? f.optionalDate("endDate")   ?? "" : "",
    status:    f.has("status")    ? f.oneOf("status", SPRINT_STATUSES) ?? "planned" : "planned",
  };
  checkDateOrder(f, value.startDate, value.endDate);
  return f.result(value);
}

export function parseSprintPatch(body: unknown): Result<SprintPatch & { moveOpenToBacklog: boolean }> {
  if (!isPlainObject(body)) return notAnObject();
  const f = new Fields(body);
  const patch: SprintPatch & { moveOpenToBacklog: boolean } = {
    moveOpenToBacklog: f.has("moveOpenToBacklog") ? f.boolean("moveOpenToBacklog") ?? false : false,
  };
  if (f.has("title"))     patch.title     = f.title();
  if (f.has("goal"))      patch.goal      = f.text("goal");
  if (f.has("startDate")) patch.startDate = f.optionalDate("startDate");
  if (f.has("endDate"))   patch.endDate   = f.optionalDate("endDate");
  if (f.has("status"))    patch.status    = f.oneOf("status", SPRINT_STATUSES);
  checkDateOrder(f, patch.startDate, patch.endDate);
  return f.result(patch);
}

// ─── Epics ────────────────────────────────────────────────────

export function parseEpicCreate(body: unknown): Result<EpicCreateInput> {
  if (!isPlainObject(body)) return notAnObject();
  const f = new Fields(body);
  const value: EpicCreateInput = {
    title:       f.title() ?? "",
    description: f.has("description") && body.description !== null ? f.text("description") ?? "" : "",
    color:       f.has("color")  ? f.color() ?? "#5a8fd4" : "#5a8fd4",
    status:      f.has("status") ? f.oneOf("status", EPIC_STATUSES) ?? "active" : "active",
  };
  return f.result(value);
}

export function parseEpicPatch(body: unknown): Result<EpicPatch> {
  if (!isPlainObject(body)) return notAnObject();
  const f = new Fields(body);
  const patch: EpicPatch = {};
  if (f.has("title"))       patch.title       = f.title();
  if (f.has("description")) patch.description = f.text("description");
  if (f.has("color"))       patch.color       = f.color();
  if (f.has("status"))      patch.status      = f.oneOf("status", EPIC_STATUSES);
  return f.result(patch);
}

// ─── Board settings ───────────────────────────────────────────

export const BOARD_SETTING_KEYS = ["showStoryPoints", "showComments", "dueReminders"] as const satisfies readonly (keyof BoardSettings)[];

/**
 * PATCH /api/settings: only known keys with boolean values. `null` is not
 * allowed here – a toggle has no "empty" state.
 */
export function parseBoardSettingsPatch(body: unknown): Result<Partial<BoardSettings>> {
  if (!isPlainObject(body)) return notAnObject();
  const errors: string[] = [];
  const patch: Partial<BoardSettings> = {};
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined) continue;
    if (!(BOARD_SETTING_KEYS as readonly string[]).includes(key)) {
      errors.push(`unknown setting: ${key}`);
    } else if (typeof value !== "boolean") {
      errors.push(`${key} must be true or false`);
    } else {
      patch[key as keyof BoardSettings] = value;
    }
  }
  if (!errors.length && Object.keys(patch).length === 0) errors.push("nothing to update");
  return errors.length ? { ok: false, errors } : { ok: true, value: patch };
}

/**
 * Settings as stored in the DB (parsed JSON): keeps only known keys with
 * boolean values, so older/garbage rows cannot leak odd values into the UI.
 */
export function storedBoardSettings(stored: unknown): Partial<BoardSettings> {
  if (!isPlainObject(stored)) return {};
  const out: Partial<BoardSettings> = {};
  for (const key of BOARD_SETTING_KEYS) {
    if (typeof stored[key] === "boolean") out[key] = stored[key];
  }
  return out;
}

// ─── Obsidian sync ────────────────────────────────────────────

export interface SyncEpic   { id: string; title: string; description: string; color: string; status: Epic["status"] }
export interface SyncSprint { id: string; title: string; goal: string; startDate: string; endDate: string; status: Sprint["status"] }
export interface SyncTask {
  id: string; title: string; status: TaskStatus; priority: Priority;
  epic: string | null; sprint: string | null; assignee: string | null;
  tags: string[]; estimate: number | null; due: string | null; body: string;
  /**
   * Complete list of blocker task ids. Missing = keep the stored blockers
   * (older vault plugins don't know the field), null/[] = no blockers.
   */
  blockedBy?: string[];
}
export interface SyncPayload {
  epics:   SyncEpic[];
  sprints: SyncSprint[];
  tasks:   SyncTask[];
  /** Entries without `id` or `title` are skipped (as before) and counted here. */
  skipped: number;
}

/** null/missing → fallback; everything else goes through the checker. */
function orDefault<T>(item: Record<string, unknown>, key: string, fallback: T, check: () => T | undefined): T {
  return item[key] === undefined || item[key] === null ? fallback : check() ?? fallback;
}

/**
 * Validates a full sync payload. Sync items are complete objects (upsert), so
 * missing optional fields mean "empty", exactly like the previous behaviour.
 * Any invalid value rejects the whole payload so nothing is half-applied.
 */
export function parseSyncPayload(body: unknown): Result<SyncPayload> {
  if (!isPlainObject(body)) return notAnObject();
  const errors: string[] = [];
  const out: SyncPayload = { epics: [], sprints: [], tasks: [], skipped: 0 };

  const list = (key: "epics" | "sprints" | "tasks"): unknown[] => {
    const v = body[key];
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) { errors.push(`${key} must be an array`); return []; }
    return v;
  };

  const each = (key: "epics" | "sprints" | "tasks", fn: (f: Fields, item: Record<string, unknown>) => void) => {
    list(key).forEach((item, i) => {
      if (!isPlainObject(item) || !item.id || !item.title) { out.skipped++; return; }
      const f = new Fields(item, `${key}[${i}].`);
      fn(f, item);
      errors.push(...f.errors);
    });
  };

  each("epics", (f, e) => {
    out.epics.push({
      id:          f.ref("id") ?? "",
      title:       f.title() ?? "",
      description: orDefault(e, "description", "", () => f.text("description")),
      color:       orDefault(e, "color", "#888", () => f.color()),
      status:      orDefault(e, "status", "active", () => f.oneOf("status", EPIC_STATUSES)),
    });
  });

  each("sprints", (f, s) => {
    const sprint: SyncSprint = {
      id:        f.ref("id") ?? "",
      title:     f.title() ?? "",
      goal:      orDefault(s, "goal", "", () => f.text("goal")),
      startDate: orDefault(s, "startDate", "", () => f.optionalDate("startDate")),
      endDate:   orDefault(s, "endDate", "", () => f.optionalDate("endDate")),
      status:    orDefault(s, "status", "planned", () => f.oneOf("status", SPRINT_STATUSES)),
    };
    checkDateOrder(f, sprint.startDate, sprint.endDate);
    out.sprints.push(sprint);
  });

  each("tasks", (f, t) => {
    out.tasks.push({
      id:       f.ref("id") ?? "",
      title:    f.title() ?? "",
      status:   orDefault(t, "status", "backlog", () => f.oneOf("status", TASK_STATUSES)),
      priority: orDefault(t, "priority", "medium", () => f.oneOf("priority", PRIORITIES)),
      epic:     f.clearable("epic",     f.ref),
      sprint:   f.clearable("sprint",   f.ref),
      assignee: f.clearable("assignee", f.ref),
      tags:     orDefault(t, "tags", [], () => f.tags()),
      estimate: f.clearable("estimate", f.estimate),
      due:      f.clearable("due",      f.date),
      body:     orDefault(t, "body", "", () => f.text("body")),
      ...syncBlockedBy(f, t),
    });
  });

  return errors.length ? { ok: false, errors } : { ok: true, value: out };
}

/** `blockedBy` of a sync task: absent → {}, null → [], else a list of task ids. */
function syncBlockedBy(f: Fields, t: Record<string, unknown>): { blockedBy?: string[] } {
  if (t.blockedBy === undefined) return {};
  if (t.blockedBy === null) return { blockedBy: [] };
  const ids = f.idList("blockedBy");
  return ids ? { blockedBy: ids } : {};
}

/**
 * Returns error messages for tasks that reference epics/sprints which neither
 * exist in the DB nor are part of the same payload.
 */
export function findUnknownSyncRefs(
  tasks: Pick<SyncTask, "id" | "epic" | "sprint">[],
  knownEpicIds: Iterable<string>,
  knownSprintIds: Iterable<string>,
): string[] {
  const epics   = new Set(knownEpicIds);
  const sprints = new Set(knownSprintIds);
  const errors: string[] = [];
  for (const t of tasks) {
    if (t.epic   && !epics.has(t.epic))     errors.push(`task ${t.id}: unknown epic "${t.epic}"`);
    if (t.sprint && !sprints.has(t.sprint)) errors.push(`task ${t.id}: unknown sprint "${t.sprint}"`);
  }
  return errors;
}
