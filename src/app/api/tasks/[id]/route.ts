/**
 * GET    /api/tasks/[id]  → Single task
 * PATCH  /api/tasks/[id]  → Update fields (e.g. status for Kanban drag)
 * DELETE /api/tasks/[id]  → Archive task
 */
import { NextRequest, NextResponse } from "next/server";
import { getTask, updateTask, deleteTask, notifyAssignee, notifyUnblocked } from "@/lib/data";
import { auth } from "@/auth";
import { canDelete } from "@/lib/permissions";
import { errorResponse, invalid } from "@/lib/api";
import { parseTaskPatch } from "@/lib/validation";


export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const task = await getTask(id);
    if (!task) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(task);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const parsed = parseTaskPatch(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);

    const actor  = session.user?.name ?? null;
    const before = parsed.value.assignee !== undefined || parsed.value.status !== undefined
      ? await getTask(id)
      : null;
    const task   = await updateTask(id, parsed.value, actor);
    if (before && parsed.value.assignee !== undefined && task.assignee !== before.assignee) {
      await notifyAssignee(task, actor ?? undefined);
    }
    // Moving a blocker to done may free the tasks waiting for it.
    if (before && before.status !== "done" && task.status === "done") {
      await notifyUnblocked(task, actor ?? undefined);
    }
    return NextResponse.json(task);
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

    if (!canDelete(session.user)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { id } = await params;
    await deleteTask(id, session.user?.name ?? null);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
