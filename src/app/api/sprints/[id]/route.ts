/**
 * PATCH  /api/sprints/[id]  → Update sprint (activate / close; closing stores a SprintReport)
 * DELETE /api/sprints/[id]  → Delete a planned sprint (admin or "canDelete"); its tasks go back to the backlog
 */
import { NextRequest, NextResponse } from "next/server";
import {
  getSprint, getSprints, updateSprint, getTasks, updateTask, deleteTask, saveSprintReport, deleteSprint,
} from "@/lib/data";
import { canDelete } from "@/lib/permissions";
import { auth } from "@/auth";
import { errorResponse, invalid } from "@/lib/api";
import { parseSprintPatch } from "@/lib/validation";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const parsed = parseSprintPatch(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);
    const { moveOpenToBacklog, ...patch } = parsed.value;

    // When activating: deactivate any currently active sprint
    if (patch.status === "active") {
      const sprints = await getSprints();
      await Promise.all(
        sprints
          .filter(s => s.status === "active" && s.id !== id)
          .map(s => updateSprint(s.id, { status: "planned" }))
      );
    }

    // When closing: snapshot the sprint first (afterwards its tasks are gone).
    // A failed report must not block closing the sprint.
    if (patch.status === "closed") {
      const current = await getSprint(id);
      if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });
      if (current.status !== "closed") {
        try {
          await saveSprintReport({ ...current, ...patch }, session.user?.name ?? null);
        } catch (err) {
          console.error("saveSprintReport failed", err);
        }
      }
    }

    // When closing: move open tasks back to backlog, archive done tasks.
    // Sequential on purpose: each call is its own transaction (activity log),
    // and many parallel transactions could exhaust the connection pool.
    if (patch.status === "closed" && moveOpenToBacklog) {
      const actor = session.user?.name ?? null;
      const tasks = await getTasks();
      for (const t of tasks.filter(t => t.sprint === id)) {
        if (t.status === "done") await deleteTask(t.id, actor);
        else await updateTask(t.id, { status: "backlog", sprint: null }, actor);
      }
    }

    const sprint = await updateSprint(id, patch);
    return NextResponse.json(sprint);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!canDelete(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const { id } = await params;
    const result = await deleteSprint(id, session.user?.name ?? null);
    if (!result.ok) {
      return result.reason === "not-found"
        ? NextResponse.json({ error: "Not found" }, { status: 404 })
        : NextResponse.json({ error: result.message }, { status: 409 });
    }
    return NextResponse.json({ movedTasks: result.movedTasks });
  } catch (err) {
    return errorResponse(err);
  }
}
