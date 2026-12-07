/**
 * POST /api/sync
 * Obsidian plugin calls this endpoint to sync markdown vault data.
 * Authenticated via x-api-key header (not session cookie).
 *
 * Payload: { tasks?, sprints?, epics? }
 * Each array contains full objects — upsert semantics (create or update by id).
 * A task's optional `blockedBy` (task ids) replaces its blockers; without the
 * field the stored blockers stay as they are.
 *
 * GET /api/sync
 * Export all data for Obsidian plugin to pull.
 */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  getSprint, getSprintReport, logChanges, notifyUnblocked, saveSprintReport, syncDependencies,
} from "@/lib/data";
import { SYNC_ACTOR } from "@/lib/activity";
import { newlyClosedSprintIds } from "@/lib/sprint-report";
import { safeEqual } from "@/lib/safe-equal";
import { blockersByTask } from "@/lib/dependencies";
import { errorResponse, invalid } from "@/lib/api";
import { findUnknownSyncRefs, parseSyncPayload } from "@/lib/validation";

function authorized(req: NextRequest): boolean {
  const key = process.env.SYNC_API_KEY;
  if (!key) return false;
  return safeEqual(req.headers.get("x-api-key") ?? "", key);
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = parseSyncPayload(body);
  if (!parsed.ok) return invalid(parsed.errors);
  const { epics, sprints, tasks, skipped } = parsed.value;

  try {
    // Sprints this sync closes; they get a report after the commit (see below).
    let closedNow: string[] = [];
    // Tasks the vault moved to done – they may free tasks waiting for them.
    const finished: { id: string; title: string }[] = [];
    // All-or-nothing: one bad record must not leave the vault half-synced.
    const synced = await db.$transaction(async tx => {
      // Tasks may only reference epics/sprints that exist or arrive with this payload.
      const [dbEpics, dbSprints] = await Promise.all([
        tx.epic.findMany({ select: { id: true } }),
        tx.sprint.findMany({ select: { id: true, status: true } }),
      ]);
      const refErrors = findUnknownSyncRefs(
        tasks,
        [...dbEpics.map(e => e.id), ...epics.map(e => e.id)],
        [...dbSprints.map(s => s.id), ...sprints.map(s => s.id)],
      );
      if (refErrors.length) throw new SyncRefError(refErrors);

      // Epics and sprints first (tasks reference them)
      for (const { id, ...data } of epics) {
        await tx.epic.upsert({ where: { id }, update: data, create: { id, ...data } });
      }
      closedNow = newlyClosedSprintIds(new Map(dbSprints.map(s => [s.id, s.status])), sprints);
      for (const { id, ...data } of sprints) {
        await tx.sprint.upsert({ where: { id }, update: data, create: { id, ...data } });
      }
      // Activity log: only real differences are logged (the plugin always sends full objects).
      const existing = new Map(
        (await tx.task.findMany({ where: { id: { in: tasks.map(t => t.id) } } })).map(t => [t.id, t]),
      );
      for (const { id, epic, sprint, blockedBy: _, ...rest } of tasks) {
        const data   = { ...rest, epicId: epic, sprintId: sprint };
        const before = existing.get(id) ?? null;
        const after  = await tx.task.upsert({ where: { id }, update: data, create: { id, ...data } });
        await logChanges(tx, id, before, after, SYNC_ACTOR);
        if (before && before.status !== "done" && after.status === "done") finished.push(after);
      }
      // Dependencies last: blockers may be tasks created by this very payload.
      const deps = await syncDependencies(
        tx,
        tasks.flatMap(t => t.blockedBy ? [{ id: t.id, blockedBy: t.blockedBy }] : []),
        SYNC_ACTOR,
      );
      if (!deps.ok) throw new SyncRefError(deps.errors);
      return { tasks: tasks.length, sprints: sprints.length, epics: epics.length };
    }, { timeout: 30_000 });

    // Snapshot sprints closed from the vault, using the state after this sync.
    // Unlike the UI, the sync does not move/archive tasks, so the order is safe.
    // An existing report wins: a sprint closed in the UI and re-closed by an
    // older vault state would otherwise get an empty snapshot.
    for (const id of closedNow) {
      try {
        const sprint = await getSprint(id);
        if (sprint && !(await getSprintReport(id))) await saveSprintReport(sprint, SYNC_ACTOR);
      } catch (err) {
        console.error("saveSprintReport (sync) failed", err);
      }
    }

    // After the commit, like in PATCH /api/tasks/[id]; failures are only logged.
    for (const task of finished) await notifyUnblocked(task, SYNC_ACTOR);

    return NextResponse.json({ ok: true, synced, skipped });
  } catch (err) {
    if (err instanceof SyncRefError) return invalid(err.errors);
    return errorResponse(err);
  }
}

class SyncRefError extends Error {
  constructor(readonly errors: string[]) {
    super("Unknown references in sync payload");
  }
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [tasks, sprints, epics, edges] = await Promise.all([
    db.task.findMany({ where: { archived: false }, orderBy: { createdAt: "desc" } }),
    db.sprint.findMany({ orderBy: { id: "asc" } }),
    db.epic.findMany({ orderBy: { createdAt: "asc" } }),
    // All blockers, archived ones included, so a round trip keeps every link.
    db.taskDependency.findMany({ select: { blockerId: true, blockedId: true } }),
  ]);
  const blockers = blockersByTask(edges);

  return NextResponse.json({
    tasks: tasks.map(t => ({
      id:       t.id,
      title:    t.title,
      status:   t.status,
      priority: t.priority,
      epic:     t.epicId   ?? undefined,
      sprint:   t.sprintId ?? undefined,
      assignee: t.assignee ?? undefined,
      tags:     t.tags,
      estimate: t.estimate ?? undefined,
      due:      t.due ?? undefined,
      body:     t.body,
      blockedBy: blockers.get(t.id) ?? [],
      created:  t.createdAt.toISOString(),
      updated:  t.updatedAt.toISOString(),
    })),
    sprints: sprints.map(s => ({
      id:        s.id,
      title:     s.title,
      goal:      s.goal,
      startDate: s.startDate,
      endDate:   s.endDate,
      status:    s.status,
    })),
    epics: epics.map(e => ({
      id:          e.id,
      title:       e.title,
      description: e.description,
      color:       e.color,
      status:      e.status,
    })),
  });
}
