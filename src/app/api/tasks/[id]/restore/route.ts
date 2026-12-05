/**
 * POST /api/tasks/[id]/restore → Un-archive a task (same right as archiving:
 * admin or "canDelete"). Tasks of a closed sprint go back to the backlog.
 */
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { restoreTask } from "@/lib/data";
import { errorResponse } from "@/lib/api";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const canRestore =
      session.user.role === "admin" ||
      session.user.permissions?.includes("canDelete");
    if (!canRestore) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const { id } = await params;
    const task = await restoreTask(id, session.user?.name ?? null);
    if (!task) return NextResponse.json({ error: "Not found or not archived" }, { status: 404 });
    return NextResponse.json(task);
  } catch (err) {
    return errorResponse(err);
  }
}
