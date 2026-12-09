/**
 * data.ts
 * Async data-access layer backed by Prisma / PostgreSQL.
 */

import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { epicIdBase, nextSprintId, uniqueEpicId } from "./ids";
import {
  NOTIFICATION_PAGE_SIZE, assignmentNotification, commentNotifications, isNotificationKind, unblockedNotifications,
  type NotificationKind, type NotificationDraft, dueReminderDrafts,
} from "./notifications";
import { creationEvent, diffTask, snapshotFromRow, type TaskEventView } from "./activity";
import { computeBurndown, sprintDays, type Burndown } from "./burndown";
import { buildSprintReport, parseSprintReport, type SprintReport } from "./sprint-report";
import { restorePlacement } from "./archive";
import { bulkPlanBlocker } from "./bulk-plan";
import { bulkEditChanges, type BulkEditPatch } from "./bulk-edit";
import { detachFromDeletedSprint, sprintDeleteBlocker } from "./sprint-delete";
import { MAX_TAGS, storedBoardSettings } from "./validation";
import { applyChecklistOp, type ChecklistOp } from "./checklist";
import { newCalendarToken } from "./ical";
import { storedMutedKinds, withoutMuted } from "./notification-prefs";
import { addDays } from "./due";
import {
  addDependencyProblem, dependencyView, planSyncDependencies,
  type AddDependencyProblem, type SyncBlockers, type DependencyEdge, type DependencyTask, type DependencyView,
} from "./dependencies";

// ─── Types ────────────────────────────────────────────────────

export type TaskStatus = "backlog" | "todo" | "in-progress" | "review" | "done";
export type Priority   = "low" | "medium" | "high" | "urgent";

export interface Task {
  id:        string;
  title:     string;
  status:    TaskStatus;
  priority:  Priority;
  epic?:     string;
  sprint?:   string;
  assignee?: string;
  createdBy?: string;
  tags:      string[];
  estimate?: number;
  due?:      string;
  created:   string;
  updated:   string;
  body:      string;
}

export interface Sprint {
  id:        string;
  title:     string;
  goal:      string;
  startDate: string;
  endDate:   string;
  status:    "planned" | "active" | "closed";
  createdBy?: string;
  tasks:     string[];
}

export interface Comment {
  id:      string;
  taskId:  string;
  author:  string;
  body:    string;
  created: string;
}

export interface Notification {
  id:            string;
  taskId:        string;
  taskTitle:     string;
  commentAuthor: string;
  commentBody:   string;
  /** Stored kind; null for old rows – use notificationKind() to read it. */
  kind:          NotificationKind | null;
  read:          boolean;
  created:       string;
}

export interface Epic {
  id:          string;
  title:       string;
  description: string;
  color:       string;
  status:      "active" | "done";
}

// ─── Users ────────────────────────────────────────────────────

export async function getUsers(): Promise<string[]> {
  const users = await db.user.findMany({ orderBy: { username: "asc" }, select: { username: true } });
  return users.map(u => u.username);
}

// ─── Task helpers ─────────────────────────────────────────────

export function toTask(row: any): Task {
  return {
    id:        row.id,
    title:     row.title,
    status:    row.status as TaskStatus,
    priority:  row.priority as Priority,
    epic:      row.epicId    ?? undefined,
    sprint:    row.sprintId  ?? undefined,
    assignee:  row.assignee  ?? undefined,
    createdBy: row.createdBy ?? undefined,
    tags:      row.tags ?? [],
    estimate:  row.estimate ?? undefined,
    due:       row.due ?? undefined,
    created:   row.createdAt.toISOString(),
    updated:   row.updatedAt.toISOString(),
    body:      row.body ?? "",
  };
}

export function toSprint(row: any): Sprint {
  return {
    id:        row.id,
    title:     row.title,
    goal:      row.goal ?? "",
    startDate: row.startDate ?? "",
    endDate:   row.endDate ?? "",
    status:    row.status as Sprint["status"],
    createdBy: row.createdBy ?? undefined,
    tasks:     (row.tasks ?? []).map((t: any) => t.id),
  };
}

export function toEpic(row: any): Epic {
  return {
    id:          row.id,
    title:       row.title,
    description: row.description ?? "",
    color:       row.color ?? "#888",
    status:      row.status as Epic["status"],
  };
}

// ─── Tasks ────────────────────────────────────────────────────

export async function getTasks(): Promise<Task[]> {
  const rows = await db.task.findMany({
    where:   { archived: false },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toTask);
}

export async function getTask(id: string): Promise<Task | null> {
  const row = await db.task.findUnique({ where: { id } });
  return row && !row.archived ? toTask(row) : null;
}

export async function createTask(
  data: Omit<Task, "id" | "created" | "updated">
): Promise<Task> {
  const row = await db.$transaction(async tx => {
    const created = await tx.task.create({
      data: {
        title:     data.title,
        status:    data.status,
        priority:  data.priority,
        epicId:    data.epic       ?? null,
        sprintId:  data.sprint     ?? null,
        assignee:  data.assignee   ?? null,
        createdBy: data.createdBy  ?? null,
        tags:      data.tags ?? [],
        estimate:  data.estimate   ?? null,
        due:       data.due        ?? null,
        body:      data.body       ?? "",
      },
    });
    await tx.taskEvent.create({ data: creationEvent(created.id, data.createdBy) });
    return created;
  });
  return toTask(row);
}

/** Optional task fields that can be cleared by sending `null`. */
type ClearableTaskField = "epic" | "sprint" | "assignee" | "estimate" | "due";

/**
 * Patch shape for updateTask. `undefined` (or a missing key) leaves a field
 * unchanged; `null` clears a clearable field. Note that JSON.stringify drops
 * `undefined`, so clients must send `null` to unset a field.
 */
export type TaskPatch = Partial<
  Omit<Task, "id" | "created" | ClearableTaskField> & {
    [K in ClearableTaskField]: Task[K] | null;
  }
>;

/**
 * Applies `patch` and logs one TaskEvent per actually changed field.
 * `actor` is the username shown in the activity log (null = unknown).
 */
export async function updateTask(
  id: string,
  patch: TaskPatch,
  actor: string | null = null,
): Promise<Task> {
  const row = await db.$transaction(async tx => {
    const before = await tx.task.findUniqueOrThrow({ where: { id } });
    const after  = await tx.task.update({
      where: { id },
      data: {
        ...(patch.title     !== undefined && { title:    patch.title }),
        ...(patch.status    !== undefined && { status:   patch.status }),
        ...(patch.priority  !== undefined && { priority: patch.priority }),
        ...(patch.epic      !== undefined && { epicId:   patch.epic ?? null }),
        ...(patch.sprint    !== undefined && { sprintId: patch.sprint ?? null }),
        ...(patch.assignee  !== undefined && { assignee: patch.assignee ?? null }),
        ...(patch.tags      !== undefined && { tags:     patch.tags }),
        ...(patch.estimate  !== undefined && { estimate: patch.estimate ?? null }),
        ...(patch.due       !== undefined && { due:      patch.due ?? null }),
        ...(patch.body      !== undefined && { body:     patch.body }),
      },
    });
    await logChanges(tx, id, before, after, actor);
    return after;
  });
  return toTask(row);
}

export type ChecklistEditResult =
  | { ok: true; task: Task }
  | { ok: false; reason: "not-found" | "conflict" };

/**
 * Applies one checklist edit to the task body (see src/lib/checklist.ts).
 * The write only succeeds if the body is unchanged since it was read, so a
 * concurrent edit is never overwritten (→ "conflict", the client reloads). Logs a `checklist.*` event instead of a generic body change.
 */
export async function editChecklist(
  id: string,
  op: ChecklistOp,
  actor: string | null = null,
): Promise<ChecklistEditResult> {
  return db.$transaction(async tx => {
    const before = await tx.task.findUnique({ where: { id } });
    if (!before || before.archived) return { ok: false, reason: "not-found" } as const;
    const res = applyChecklistOp(before.body, op);
    if (!res.ok) return { ok: false, reason: res.reason } as const;
    if (!res.change) return { ok: true, task: toTask(before) } as const;
    // Optimistic: only write if the body is still the one the edit was computed on.
    const { count } = await tx.task.updateMany({ where: { id, body: before.body }, data: { body: res.body } });
    if (count === 0) return { ok: false, reason: "conflict" } as const;
    await tx.taskEvent.create({
      data: { taskId: id, actor, field: res.change.field, fromValue: res.change.from, toValue: res.change.to },
    });
    return { ok: true, task: toTask({ ...before, body: res.body, updatedAt: new Date() }) } as const;
  });
}

// ─── Dependencies ─────────────────────────────────────────────

const DEP_TASK_SELECT = { id: true, title: true, status: true, archived: true, assignee: true } as const;
const EMPTY_VIEW: DependencyView = { blockedBy: [], blocks: [], blocked: false };

/** Blockers and blocked tasks of one (non-archived) task; null if it does not exist. */
export async function getDependencies(taskId: string): Promise<DependencyView | null> {
  const task = await db.task.findUnique({ where: { id: taskId }, select: { archived: true } });
  if (!task || task.archived) return null;
  const rows = await db.taskDependency.findMany({
    where:   { OR: [{ blockedId: taskId }, { blockerId: taskId }] },
    include: { blocker: { select: DEP_TASK_SELECT }, blocked: { select: DEP_TASK_SELECT } },
  });
  const tasks = new Map<string, DependencyTask>();
  for (const r of rows) {
    tasks.set(r.blocker.id, r.blocker);
    // Archived tasks that wait for this one are no longer relevant.
    if (!r.blocked.archived) tasks.set(r.blocked.id, r.blocked);
  }
  return dependencyView(taskId, rows, tasks);
}

/**
 * All "blocked by" edges whose blocked task is not archived – the board and
 * backlog derive the ⛔ state from these plus the tasks' current status.
 */
export async function getDependencyEdges(): Promise<DependencyEdge[]> {
  return db.taskDependency.findMany({
    where:  { blocked: { archived: false } },
    select: { blockerId: true, blockedId: true },
  });
}

/**
 * Saves notification drafts, minus the kinds their recipients switched off
 * (Account → Notifications). Returns how many were created.
 */
async function deliverNotifications(drafts: readonly NotificationDraft[]): Promise<number> {
  if (drafts.length === 0) return 0;
  const users = await db.user.findMany({
    where:  { username: { in: [...new Set(drafts.map(d => d.recipient))] } },
    select: { username: true, mutedNotifications: true },
  });
  const kept = withoutMuted(drafts, new Map(users.map(u => [u.username, storedMutedKinds(u.mutedNotifications)])));
  if (kept.length > 0) await db.notification.createMany({ data: kept });
  return kept.length;
}

/**
 * Called after `task` moved to done: notifies the assignees of tasks for which
 * it was the last open blocker. Errors are logged, not thrown.
 */
export async function notifyUnblocked(task: Pick<Task, "id" | "title">, actor: string | undefined): Promise<void> {
  try {
    const rows = await db.taskDependency.findMany({
      where:  { blockerId: task.id, blocked: { archived: false } },
      select: { blocked: { select: {
        id: true, title: true, status: true, assignee: true,
        blockedBy: { select: { blocker: { select: { id: true, status: true, archived: true } } } },
      } } },
    });
    const drafts = unblockedNotifications(
      task,
      rows.map(r => ({ ...r.blocked, blockers: r.blocked.blockedBy.map(b => b.blocker) })),
      actor,
    );
    await deliverNotifications(drafts);
  } catch (err) {
    console.error("notifyUnblocked failed", err);
  }
}

/**
 * Applies the vault's `blockedBy` lists inside the sync transaction (tasks
 * must already be upserted). Each listed task gets exactly these blockers;
 * changes are logged like in the UI. Returns errors instead of writing if a
 * list is invalid (unknown id, self-link, too many, cycle).
 */
export async function syncDependencies(
  tx: Tx,
  incoming: readonly SyncBlockers[],
  actor: string,
): Promise<{ ok: true; added: number; removed: number } | { ok: false; errors: string[] }> {
  if (incoming.length === 0) return { ok: true, added: 0, removed: 0 };
  const [edges, tasks] = await Promise.all([
    tx.taskDependency.findMany({ select: { blockerId: true, blockedId: true } }),
    tx.task.findMany({ select: { id: true, title: true } }),
  ]);
  const titles = new Map(tasks.map(t => [t.id, t.title]));
  const plan   = planSyncDependencies(edges, incoming, new Set(titles.keys()));
  if (!plan.ok) return plan;
  for (const e of plan.remove) {
    await tx.taskDependency.deleteMany({ where: e });
  }
  if (plan.add.length) {
    await tx.taskDependency.createMany({ data: plan.add.map(e => ({ ...e, createdBy: actor })) });
  }
  const events = [
    ...plan.add.map(e => ({
      taskId: e.blockedId, actor, field: "dependency.add", fromValue: null, toValue: titles.get(e.blockerId) ?? e.blockerId,
    })),
    ...plan.remove.map(e => ({
      taskId: e.blockedId, actor, field: "dependency.remove", fromValue: titles.get(e.blockerId) ?? e.blockerId, toValue: null,
    })),
  ];
  if (events.length) await tx.taskEvent.createMany({ data: events });
  return { ok: true, added: plan.add.length, removed: plan.remove.length };
}

export type DependencyChangeResult =
  | { ok: true; view: DependencyView }
  | { ok: false; reason: "not-found" | "blocker-not-found" }
  | { ok: false; reason: AddDependencyProblem };

/**
 * Adds "`taskId` is blocked by `blockerId`". Both tasks must exist and not be
 * archived; self-links, duplicates and cycles are refused. Logged on the
 * blocked task as `dependency.add` with the blocker's title.
 */
export async function addDependency(
  taskId: string,
  blockerId: string,
  actor: string | null = null,
): Promise<DependencyChangeResult> {
  const res = await db.$transaction(async tx => {
    const [task, blocker] = await Promise.all([
      tx.task.findUnique({ where: { id: taskId },    select: { archived: true } }),
      tx.task.findUnique({ where: { id: blockerId }, select: { archived: true, title: true } }),
    ]);
    if (!task || task.archived) return { ok: false, reason: "not-found" } as const;
    if (!blocker || blocker.archived) return { ok: false, reason: "blocker-not-found" } as const;
    // Small teams: the whole graph is a few hundred rows at most.
    const edges   = await tx.taskDependency.findMany({ select: { blockerId: true, blockedId: true } });
    const problem = addDependencyProblem(taskId, blockerId, edges);
    if (problem) return { ok: false, reason: problem } as const;
    await tx.taskDependency.create({ data: { blockerId, blockedId: taskId, createdBy: actor } });
    await tx.taskEvent.create({
      data: { taskId, actor, field: "dependency.add", fromValue: null, toValue: blocker.title },
    });
    return { ok: true } as const;
  }, { isolationLevel: "Serializable" }); // two opposite links at once must not form a cycle (→ P2034, 409)
  if (!res.ok) return res;
  return { ok: true, view: (await getDependencies(taskId)) ?? EMPTY_VIEW };
}

/** Removes "`taskId` is blocked by `blockerId`" (no-op if it does not exist). */
export async function removeDependency(
  taskId: string,
  blockerId: string,
  actor: string | null = null,
): Promise<DependencyChangeResult> {
  const task = await db.task.findUnique({ where: { id: taskId }, select: { archived: true } });
  if (!task || task.archived) return { ok: false, reason: "not-found" };
  await db.$transaction(async tx => {
    const { count } = await tx.taskDependency.deleteMany({ where: { blockerId, blockedId: taskId } });
    if (count === 0) return;
    const blocker = await tx.task.findUnique({ where: { id: blockerId }, select: { title: true } });
    await tx.taskEvent.create({
      data: { taskId, actor, field: "dependency.remove", fromValue: blocker?.title ?? blockerId, toValue: null },
    });
  });
  return { ok: true, view: (await getDependencies(taskId)) ?? EMPTY_VIEW };
}

export type PlanTasksResult =
  | { ok: true; tasks: Task[]; changed: number }
  | { ok: false; reason: "sprint-not-found" }
  | { ok: false; reason: "tasks-not-found"; ids: string[] }
  | { ok: false; reason: "blocked"; message: string };

/**
 * Moves several tasks into `sprintId` (null = out of their sprint) in one
 * transaction: either all of them move or none. Only the sprint changes
 * (status stays, same as the single PATCH); every actual change is logged.
 * Missing or archived tasks fail the whole request.
 */
export async function planTasks(
  ids: string[],
  sprintId: string | null,
  actor: string | null = null,
): Promise<PlanTasksResult> {
  return db.$transaction(async tx => {
    if (sprintId) {
      const sprint = await tx.sprint.findUnique({ where: { id: sprintId }, select: { status: true } });
      if (!sprint) return { ok: false, reason: "sprint-not-found" } as const;
      const blocker = bulkPlanBlocker(sprint.status as Sprint["status"]);
      if (blocker) return { ok: false, reason: "blocked", message: blocker } as const;
    }

    const rows  = await tx.task.findMany({ where: { id: { in: ids }, archived: false } });
    const found = new Map(rows.map(r => [r.id, r]));
    const missing = ids.filter(id => !found.has(id));
    if (missing.length) return { ok: false, reason: "tasks-not-found", ids: missing } as const;

    const result: Task[] = [];
    let changed = 0;
    for (const id of ids) {
      const before = found.get(id)!;
      if (before.sprintId === sprintId) { result.push(toTask(before)); continue; }
      const after = await tx.task.update({ where: { id }, data: { sprintId } });
      await logChanges(tx, id, before, after, actor);
      result.push(toTask(after));
      changed++;
    }
    return { ok: true, tasks: result, changed } as const;
  }, { timeout: 20_000 }); // up to MAX_BULK_TASKS sequential updates
}

export type EditTasksResult =
  | { ok: true; tasks: Task[]; changed: number; reassigned: Task[] }
  | { ok: false; reason: "epic-not-found" }
  | { ok: false; reason: "tasks-not-found"; ids: string[] }
  | { ok: false; reason: "too-many-tags"; ids: string[] };

/**
 * Sets priority/assignee/epic and adds/removes tags on several tasks in one transaction (all or
 * nothing, like planTasks). Only actually changed fields are written and
 * logged. `reassigned` lists the tasks whose assignee changed so the caller
 * can notify the new assignees after the commit.
 */
export async function editTasks(
  ids: string[],
  set: BulkEditPatch,
  actor: string | null = null,
): Promise<EditTasksResult> {
  return db.$transaction(async tx => {
    if (set.epic) {
      const epic = await tx.epic.findUnique({ where: { id: set.epic }, select: { id: true } });
      if (!epic) return { ok: false, reason: "epic-not-found" } as const;
    }

    const rows  = await tx.task.findMany({ where: { id: { in: ids }, archived: false } });
    const found = new Map(rows.map(r => [r.id, r]));
    const missing = ids.filter(id => !found.has(id));
    if (missing.length) return { ok: false, reason: "tasks-not-found", ids: missing } as const;

    const diffs = new Map(ids.map(id => [id, bulkEditChanges(toTask(found.get(id)!), set)]));
    const tooMany = ids.filter(id => (diffs.get(id)!.tags?.length ?? 0) > MAX_TAGS);
    if (tooMany.length) return { ok: false, reason: "too-many-tags", ids: tooMany } as const;

    const result: Task[] = [];
    const reassigned: Task[] = [];
    let changed = 0;
    for (const id of ids) {
      const before = found.get(id)!;
      const diff   = diffs.get(id)!;
      if (Object.keys(diff).length === 0) { result.push(toTask(before)); continue; }
      const after = await tx.task.update({
        where: { id },
        data: {
          ...(diff.priority !== undefined && { priority: diff.priority }),
          ...(diff.assignee !== undefined && { assignee: diff.assignee ?? null }),
          ...(diff.epic     !== undefined && { epicId:   diff.epic ?? null }),
          ...(diff.tags     !== undefined && { tags:     diff.tags }),
        },
      });
      await logChanges(tx, id, before, after, actor);
      const task = toTask(after);
      result.push(task);
      if (diff.assignee !== undefined) reassigned.push(task);
      changed++;
    }
    return { ok: true, tasks: result, changed, reassigned } as const;
  }, { timeout: 20_000 }); // up to MAX_BULK_TASKS sequential updates
}

/** Archives (soft-deletes) a task and logs it. */
export async function deleteTask(id: string, actor: string | null = null): Promise<void> {
  await db.$transaction(async tx => {
    const before = await tx.task.findUniqueOrThrow({ where: { id } });
    const after  = await tx.task.update({ where: { id }, data: { archived: true } });
    await logChanges(tx, id, before, after, actor);
  });
}

export type ArchiveTasksResult =
  | { ok: true; archived: number }
  | { ok: false; reason: "tasks-not-found"; ids: string[] };

/**
 * Archives several tasks in one transaction, all or nothing: if any id is
 * unknown or already archived, nothing changes. Each task gets its own
 * "archived" activity event.
 */
export async function archiveTasks(ids: string[], actor: string | null = null): Promise<ArchiveTasksResult> {
  return db.$transaction(async tx => {
    const rows    = await tx.task.findMany({ where: { id: { in: ids }, archived: false } });
    const found   = new Map(rows.map(r => [r.id, r]));
    const missing = ids.filter(id => !found.has(id));
    if (missing.length) return { ok: false, reason: "tasks-not-found", ids: missing } as const;

    for (const id of ids) {
      const after = await tx.task.update({ where: { id }, data: { archived: true } });
      await logChanges(tx, id, found.get(id)!, after, actor);
    }
    return { ok: true, archived: ids.length } as const;
  }, { timeout: 20_000 }); // up to MAX_BULK_TASKS sequential updates
}

/** Archived tasks, most recently archived first (`updated` ≈ archive time). */
export async function getArchivedTasks(limit = 500): Promise<Task[]> {
  const rows = await db.task.findMany({
    where:   { archived: true },
    orderBy: { updatedAt: "desc" },
    take:    limit,
  });
  return rows.map(toTask);
}

/**
 * Un-archives a task and logs it ("restored the task"). Tasks of a closed
 * sprint go back to the backlog (see restorePlacement). Returns null if the
 * task does not exist or is not archived.
 */
export async function restoreTask(id: string, actor: string | null = null): Promise<Task | null> {
  const row = await db.$transaction(async tx => {
    const before = await tx.task.findUnique({ where: { id }, include: { sprint: { select: { status: true } } } });
    if (!before || !before.archived) return null;
    const move  = restorePlacement({ status: before.status, sprint: before.sprintId }, before.sprint?.status);
    const after = await tx.task.update({
      where: { id },
      data: {
        archived: false,
        ...(move.status !== undefined && { status: move.status }),
        ...(move.sprint !== undefined && { sprintId: move.sprint }),
      },
    });
    await logChanges(tx, id, before, after, actor);
    return after;
  });
  return row ? toTask(row) : null;
}

export type RestoreTasksResult =
  | { ok: true; restored: number; toBacklog: number }
  | { ok: false; reason: "tasks-not-found"; ids: string[] };

/**
 * Un-archives several tasks in one transaction, same placement rule and
 * activity log as restoreTask. All-or-nothing: if any id is unknown or not
 * archived (anymore), nothing changes and those ids are returned.
 * `toBacklog` counts tasks that went back to the backlog because their
 * sprint is closed or gone.
 */
export async function restoreTasks(ids: string[], actor: string | null = null): Promise<RestoreTasksResult> {
  return db.$transaction(async tx => {
    const rows    = await tx.task.findMany({
      where:   { id: { in: ids }, archived: true },
      include: { sprint: { select: { status: true } } },
    });
    const found   = new Map(rows.map(r => [r.id, r]));
    const missing = ids.filter(id => !found.has(id));
    if (missing.length) return { ok: false, reason: "tasks-not-found", ids: missing } as const;

    let toBacklog = 0;
    for (const id of ids) {
      const before = found.get(id)!;
      const move   = restorePlacement({ status: before.status, sprint: before.sprintId }, before.sprint?.status);
      if (move.sprint !== undefined) toBacklog++;
      const after  = await tx.task.update({
        where: { id },
        data: {
          archived: false,
          ...(move.status !== undefined && { status: move.status }),
          ...(move.sprint !== undefined && { sprintId: move.sprint }),
        },
      });
      await logChanges(tx, id, before, after, actor);
    }
    return { ok: true, restored: ids.length, toBacklog } as const;
  }, { timeout: 20_000 }); // up to MAX_BULK_TASKS sequential updates
}

type Tx = Prisma.TransactionClient;

/** Writes the activity events for a task change inside the given transaction. */
export async function logChanges(
  tx: Tx,
  taskId: string,
  before: Parameters<typeof snapshotFromRow>[0] | null,
  after:  Parameters<typeof snapshotFromRow>[0],
  actor:  string | null | undefined,
): Promise<void> {
  const events = before
    ? diffTask(taskId, snapshotFromRow(before), snapshotFromRow(after), actor)
    : [creationEvent(taskId, actor)];
  if (events.length) await tx.taskEvent.createMany({ data: events });
}

// ─── Activity ─────────────────────────────────────────────────

/** Activity log of one task: the latest `limit` events, oldest first. */
export async function getTaskEvents(taskId: string, limit = 500): Promise<TaskEventView[]> {
  const rows = await db.taskEvent.findMany({
    where:   { taskId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take:    limit,
  });
  return rows.reverse().map(r => ({
    id:        r.id,
    taskId:    r.taskId,
    actor:     r.actor,
    field:     r.field,
    fromValue: r.fromValue,
    toValue:   r.toValue,
    created:   r.createdAt.toISOString(),
  }));
}

/**
 * Burndown for a sprint, reconstructed from the activity log. Includes tasks
 * that were moved out of the sprint or archived later. Null without valid dates.
 */
export async function getSprintBurndown(
  sprint: Pick<Sprint, "id" | "startDate" | "endDate">,
  now: Date = new Date(),
): Promise<Burndown | null> {
  const days = sprintDays(sprint.startDate, sprint.endDate);
  if (!days.length) return null;
  const since = new Date(`${days[0]}T00:00:00Z`);

  const [current, moved, first] = await Promise.all([
    db.task.findMany({ where: { sprintId: sprint.id }, select: { id: true } }),
    db.taskEvent.findMany({
      where:  { field: "sprint", createdAt: { gte: since }, OR: [{ fromValue: sprint.id }, { toValue: sprint.id }] },
      select: { taskId: true },
    }),
    db.taskEvent.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
  ]);
  const ids = [...new Set([...current.map(t => t.id), ...moved.map(e => e.taskId)])];

  const [tasks, events] = await Promise.all([
    db.task.findMany({
      where:  { id: { in: ids } },
      select: { id: true, sprintId: true, status: true, estimate: true, archived: true, createdAt: true },
    }),
    db.taskEvent.findMany({
      where:  { taskId: { in: ids }, createdAt: { gte: since } },
      select: { taskId: true, field: true, fromValue: true, toValue: true, createdAt: true },
    }),
  ]);

  return computeBurndown({
    sprintId:  sprint.id,
    startDate: sprint.startDate,
    endDate:   sprint.endDate,
    now:       now.toISOString(),
    logStart:  first?.createdAt.toISOString() ?? null,
    tasks: tasks.map(t => ({
      id: t.id, sprint: t.sprintId, status: t.status, estimate: t.estimate,
      archived: t.archived, created: t.createdAt.toISOString(),
    })),
    events: events.map(e => ({ ...e, created: e.createdAt.toISOString() })),
  });
}

// ─── Comments ─────────────────────────────────────────────────

export async function getComments(taskId: string): Promise<Comment[]> {
  const rows = await db.comment.findMany({
    where:   { taskId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(r => ({
    id:      r.id,
    taskId:  r.taskId,
    author:  r.author,
    body:    r.body,
    created: r.createdAt.toISOString(),
  }));
}

export async function createComment(
  taskId: string,
  author: string,
  body:   string,
): Promise<Comment> {
  const row = await db.comment.create({
    data: { taskId, author, body },
  });
  return {
    id:      row.id,
    taskId:  row.taskId,
    author:  row.author,
    body:    row.body,
    created: row.createdAt.toISOString(),
  };
}

// ─── Notifications ────────────────────────────────────────────

function toNotification(r: any): Notification {
  return {
    id:            r.id,
    taskId:        r.taskId,
    taskTitle:     r.taskTitle,
    commentAuthor: r.commentAuthor,
    commentBody:   r.commentBody,
    kind:          isNotificationKind(r.kind) ? r.kind : null,
    read:          r.read,
    created:       r.createdAt.toISOString(),
  };
}

/**
 * One page of the recipient's notifications, newest first. With `before`
 * (a notification id) the page continues after that one; an id that is
 * unknown or belongs to someone else yields an empty page.
 */
export async function getNotifications(recipient: string, before?: string | null): Promise<Notification[]> {
  let olderThan = {};
  if (before) {
    const cursor = await db.notification.findFirst({
      where:  { id: before, recipient },
      select: { id: true, createdAt: true },
    });
    if (!cursor) return [];
    // (createdAt, id) is unique and matches the sort order, so rows with the
    // same timestamp are neither skipped nor shown twice.
    olderThan = {
      OR: [
        { createdAt: { lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, id: { lt: cursor.id } },
      ],
    };
  }
  const rows = await db.notification.findMany({
    where:   { recipient, ...olderThan },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take:    NOTIFICATION_PAGE_SIZE,
  });
  return rows.map(toNotification);
}

/** Last reminder check per user: day + time, so the 30 s bell poll stays cheap. */
const reminderChecks = new Map<string, { day: string; at: number }>();
const REMINDER_CHECK_INTERVAL_MS = 5 * 60_000;

/**
 * Creates due-date reminders ("due today" / "overdue") for the user's open
 * tasks – lazily on notification reads, so no cron job is needed. Each
 * reminder is sent once per task, state and due date (see dueReminderDrafts).
 * Checks at most every 5 minutes per user and day (in-memory, per process);
 * errors are logged, never thrown, so the bell keeps working.
 * Returns the number of new reminders.
 */
export async function ensureDueReminders(recipient: string, today: string): Promise<number> {
  const last = reminderChecks.get(recipient);
  const now  = Date.now();
  if (last && last.day === today && now - last.at < REMINDER_CHECK_INTERVAL_MS) return 0;
  reminderChecks.set(recipient, { day: today, at: now });
  try {
    if (!(await getBoardSettings()).dueReminders) return 0;
    const user = await db.user.findUnique({
      where:  { username: recipient },
      select: { remindDueTomorrow: true, mutedNotifications: true },
    });
    if (user && storedMutedKinds(user.mutedNotifications).has("due")) return 0;
    const tomorrow = user?.remindDueTomorrow ?? false;
    // "YYYY-MM-DD" strings compare like dates; odd old values are filtered by the pure helper.
    const tasks = await db.task.findMany({
      where:  {
        assignee: recipient, archived: false, status: { not: "done" },
        due: { not: null, lte: tomorrow ? addDays(today, 1) : today },
      },
      select: { id: true, title: true, status: true, due: true, assignee: true },
    });
    if (tasks.length === 0) return 0;
    const sent = await db.notification.findMany({
      where:  { recipient, kind: "due", taskId: { in: tasks.map(t => t.id) } },
      select: { taskId: true, commentBody: true },
    });
    const existing = new Map<string, Set<string>>();
    for (const n of sent) {
      const set = existing.get(n.taskId) ?? new Set<string>();
      set.add(n.commentBody);
      existing.set(n.taskId, set);
    }
    return await deliverNotifications(dueReminderDrafts(recipient, tasks, existing, today, tomorrow));
  } catch (err) {
    console.error("ensureDueReminders failed", err);
    return 0;
  }
}

/** Unread notifications of the recipient – all of them, not just the newest page. */
export async function countUnreadNotifications(recipient: string): Promise<number> {
  return db.notification.count({ where: { recipient, read: false } });
}

/** Notifies the task's assignee that `actor` assigned it to them (no-op for self-assignment). */
export async function notifyAssignee(task: Task, actor: string | undefined): Promise<void> {
  const draft = assignmentNotification(task, actor);
  if (!draft) return;
  try {
    await deliverNotifications([draft]);
  } catch (err) {
    // A failed notification must not fail the task change itself.
    console.error("notifyAssignee failed", err);
  }
}

/**
 * Notifies assignee, creator and @mentioned users about a new comment.
 * Errors are logged, not thrown – the comment itself is already saved.
 */
export async function notifyCommentRecipients(task: Task, author: string, body: string): Promise<void> {
  try {
    await deliverNotifications(commentNotifications(task, author, body, await getUsers()));
  } catch (err) {
    console.error("notifyCommentRecipients failed", err);
  }
}

/** Marks the recipient's notifications as read – all, or only `ids` (others' ids are ignored). */
export async function markNotificationsRead(recipient: string, ids?: readonly string[] | null): Promise<void> {
  await db.notification.updateMany({
    where: { recipient, read: false, ...(ids ? { id: { in: [...ids] } } : {}) },
    data:  { read: true },
  });
}

// ─── Sprints ──────────────────────────────────────────────────

export async function getSprints(): Promise<Sprint[]> {
  const rows = await db.sprint.findMany({
    include: { tasks: { where: { archived: false }, select: { id: true } } },
    orderBy: { id: "asc" },
  });
  return rows.map(toSprint);
}

export async function getActiveSprint(): Promise<Sprint | null> {
  const row = await db.sprint.findFirst({
    where:   { status: "active" },
    include: { tasks: { where: { archived: false }, select: { id: true } } },
  });
  return row ? toSprint(row) : null;
}

export async function createSprint(
  data: Omit<Sprint, "id" | "tasks">
): Promise<Sprint> {
  const existing = await db.sprint.findMany({ select: { id: true } });
  const id       = nextSprintId(existing.map(s => s.id));
  const row   = await db.sprint.create({
    data: {
      id,
      title:     data.title,
      goal:      data.goal      ?? "",
      startDate: data.startDate ?? "",
      endDate:   data.endDate   ?? "",
      status:    data.status    ?? "planned",
      createdBy: data.createdBy ?? null,
    },
    include: { tasks: { where: { archived: false }, select: { id: true } } },
  });
  return toSprint(row);
}

export async function updateSprint(
  id: string,
  patch: Partial<Omit<Sprint, "id" | "tasks">>
): Promise<Sprint> {
  const row = await db.sprint.update({
    where: { id },
    data: {
      ...(patch.title     !== undefined && { title:     patch.title }),
      ...(patch.goal      !== undefined && { goal:      patch.goal }),
      ...(patch.startDate !== undefined && { startDate: patch.startDate }),
      ...(patch.endDate   !== undefined && { endDate:   patch.endDate }),
      ...(patch.status    !== undefined && { status:    patch.status }),
    },
    include: { tasks: { where: { archived: false }, select: { id: true } } },
  });
  return toSprint(row);
}

export async function getSprint(id: string): Promise<Sprint | null> {
  const row = await db.sprint.findUnique({
    where:   { id },
    include: { tasks: { where: { archived: false }, select: { id: true } } },
  });
  return row ? toSprint(row) : null;
}

export type DeleteSprintResult =
  | { ok: true; movedTasks: number }
  | { ok: false; reason: "not-found" }
  | { ok: false; reason: "blocked"; message: string };

/**
 * Deletes a planned sprint (see sprintDeleteBlocker). Its tasks leave the
 * sprint first – open ones go back to the backlog, each change is logged.
 * Runs in one transaction so a sprint is never half-deleted.
 */
export async function deleteSprint(id: string, actor: string | null = null): Promise<DeleteSprintResult> {
  return db.$transaction(async tx => {
    const sprint = await tx.sprint.findUnique({ where: { id }, select: { status: true } });
    if (!sprint) return { ok: false, reason: "not-found" } as const;
    const blocker = sprintDeleteBlocker(sprint.status);
    if (blocker) return { ok: false, reason: "blocked", message: blocker } as const;

    const tasks = await tx.task.findMany({ where: { sprintId: id } });
    let movedTasks = 0;
    for (const before of tasks) {
      const move  = detachFromDeletedSprint(before);
      const after = await tx.task.update({
        where: { id: before.id },
        data:  { sprintId: null, ...(move.status !== undefined && { status: move.status }) },
      });
      if (!before.archived) {
        movedTasks++;
        await logChanges(tx, before.id, before, after, actor);
      }
    }
    await tx.sprintReport.deleteMany({ where: { sprintId: id } });
    await tx.sprint.delete({ where: { id } });
    return { ok: true, movedTasks } as const;
  });
}

// ─── Sprint reports ───────────────────────────────────────────

/**
 * Builds and stores the closing snapshot of a sprint. Must run *before* open
 * tasks are moved to the backlog and done tasks are archived.
 */
export async function saveSprintReport(
  sprint: Pick<Sprint, "id" | "title" | "goal" | "startDate" | "endDate">,
  closedBy: string | null,
  now: Date = new Date(),
): Promise<SprintReport> {
  const [rows, burndown] = await Promise.all([
    db.task.findMany({
      where:  { sprintId: sprint.id, archived: false },
      select: { id: true, title: true, status: true, estimate: true, assignee: true },
    }),
    getSprintBurndown(sprint, now),
  ]);
  const report = buildSprintReport({ sprint, tasks: rows, burndown, closedAt: now.toISOString(), closedBy });
  // Prisma's Json input type does not accept interfaces directly; the report is plain JSON data.
  const data = JSON.parse(JSON.stringify(report));
  await db.sprintReport.upsert({
    where:  { sprintId: sprint.id },
    create: { sprintId: sprint.id, data },
    update: { data },
  });
  return report;
}

export async function getSprintReport(sprintId: string): Promise<SprintReport | null> {
  const row = await db.sprintReport.findUnique({ where: { sprintId } });
  return row ? parseSprintReport(row.data) : null;
}

/** All valid stored reports, keyed by sprint id. */
export async function getSprintReports(): Promise<Record<string, SprintReport>> {
  const rows = await db.sprintReport.findMany();
  const out: Record<string, SprintReport> = {};
  for (const row of rows) {
    const report = parseSprintReport(row.data);
    if (report) out[row.sprintId] = report;
  }
  return out;
}

// ─── Epics ────────────────────────────────────────────────────

export async function getEpics(): Promise<Epic[]> {
  const rows = await db.epic.findMany({ orderBy: { createdAt: "asc" } });
  return rows.map(toEpic);
}

export async function createEpic(
  data: Omit<Epic, "id">
): Promise<Epic> {
  const existing = await db.epic.findMany({
    where:  { id: { startsWith: epicIdBase(data.title) } },
    select: { id: true },
  });
  const id  = uniqueEpicId(data.title, existing.map(e => e.id));
  const row = await db.epic.create({
    data: {
      id,
      title:       data.title,
      description: data.description ?? "",
      color:       data.color  ?? "#5a8fd4",
      status:      data.status ?? "active",
    },
  });
  return toEpic(row);
}

export async function updateEpic(
  id: string,
  patch: Partial<Omit<Epic, "id">>
): Promise<Epic> {
  const row = await db.epic.update({
    where: { id },
    data: {
      ...(patch.title       !== undefined && { title:       patch.title }),
      ...(patch.description !== undefined && { description: patch.description }),
      ...(patch.color       !== undefined && { color:       patch.color }),
      ...(patch.status      !== undefined && { status:      patch.status }),
    },
  });
  return toEpic(row);
}

export type DeleteEpicResult =
  | { ok: true; detachedArchived: number }
  | { ok: false; reason: "not-found" }
  | { ok: false; reason: "in-use"; openTasks: number };

/**
 * Deletes an epic that no active task uses any more. Archived tasks would
 * otherwise block the delete via the foreign key (previously a confusing
 * 400 "Referenced record does not exist"); they lose the epic reference,
 * like archived tasks of a deleted sprint lose theirs.
 */
export async function deleteEpic(id: string): Promise<DeleteEpicResult> {
  return db.$transaction(async tx => {
    const epic = await tx.epic.findUnique({ where: { id }, select: { id: true } });
    if (!epic) return { ok: false, reason: "not-found" } as const;
    const openTasks = await tx.task.count({ where: { epicId: id, archived: false } });
    if (openTasks > 0) return { ok: false, reason: "in-use", openTasks } as const;
    const { count } = await tx.task.updateMany({
      where: { epicId: id, archived: true },
      data:  { epicId: null },
    });
    await tx.epic.delete({ where: { id } });
    return { ok: true, detachedArchived: count } as const;
  });
}

// ─── Board Settings ───────────────────────────────────────────

export interface BoardSettings {
  showStoryPoints: boolean;
  showComments:    boolean;
  /** Assignees get "due today" / "overdue" notifications. */
  dueReminders:    boolean;
}

const BOARD_SETTINGS_KEY = "board";
const BOARD_SETTINGS_DEFAULT: BoardSettings = {
  showStoryPoints: true,
  showComments:    true,
  dueReminders:    true,
};

export async function getBoardSettings(): Promise<BoardSettings> {
  const row = await db.setting.findUnique({ where: { key: BOARD_SETTINGS_KEY } });
  if (!row) return { ...BOARD_SETTINGS_DEFAULT };
  try {
    return { ...BOARD_SETTINGS_DEFAULT, ...storedBoardSettings(JSON.parse(row.value)) };
  } catch {
    return { ...BOARD_SETTINGS_DEFAULT };
  }
}

export async function updateBoardSettings(
  patch: Partial<BoardSettings>
): Promise<BoardSettings> {
  const current = await getBoardSettings();
  const next    = { ...current, ...patch };
  await db.setting.upsert({
    where:  { key: BOARD_SETTINGS_KEY },
    create: { key: BOARD_SETTINGS_KEY, value: JSON.stringify(next) },
    update: { value: JSON.stringify(next) },
  });
  return next;
}

// ─── Calendar feed tokens ─────────────────────────────────────
// Stored in the Setting table (no migration): one row token → user id for the
// public feed lookup, one row user id → token for the owner's settings.

const calTokenKey = (token: string)  => `calendar-token:${token}`;
const calUserKey  = (userId: string) => `calendar-user:${userId}`;

/** The user's current feed token, or null if none was created (or it was revoked). */
export async function getCalendarToken(userId: string): Promise<string | null> {
  const row = await db.setting.findUnique({ where: { key: calUserKey(userId) } });
  return row?.value || null;
}

/** Creates a new feed token for the user; an older one stops working at once. */
export async function rotateCalendarToken(userId: string): Promise<string> {
  const token = newCalendarToken();
  await db.$transaction(async tx => {
    const old = await tx.setting.findUnique({ where: { key: calUserKey(userId) } });
    if (old?.value) await tx.setting.deleteMany({ where: { key: calTokenKey(old.value) } });
    await tx.setting.upsert({
      where:  { key: calUserKey(userId) },
      create: { key: calUserKey(userId), value: token },
      update: { value: token },
    });
    await tx.setting.create({ data: { key: calTokenKey(token), value: userId } });
  });
  return token;
}

/** Deletes the user's feed token; subscribed calendars get 404 from then on. */
export async function revokeCalendarToken(userId: string): Promise<void> {
  await db.$transaction(async tx => {
    const old = await tx.setting.findUnique({ where: { key: calUserKey(userId) } });
    if (old?.value) await tx.setting.deleteMany({ where: { key: calTokenKey(old.value) } });
    await tx.setting.deleteMany({ where: { key: calUserKey(userId) } });
  });
}

/**
 * Data for the public feed of a token: null if the token is unknown or its
 * user was deleted meanwhile. Archived tasks are left out.
 */
export async function getCalendarFeed(token: string): Promise<{
  username: string; tasks: Task[]; sprints: Sprint[]; epics: Epic[];
} | null> {
  const row = await db.setting.findUnique({ where: { key: calTokenKey(token) } });
  if (!row) return null;
  const user = await db.user.findUnique({ where: { id: row.value }, select: { username: true } });
  if (!user) return null;
  const [tasks, sprints, epics] = await Promise.all([getTasks(), getSprints(), getEpics()]);
  return { username: user.username, tasks, sprints, epics };
}
