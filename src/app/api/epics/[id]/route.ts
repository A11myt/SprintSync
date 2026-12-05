/**
 * PATCH  /api/epics/[id]  → Update epic
 * DELETE /api/epics/[id]  → Delete epic (admin only; 409 while active tasks use it,
 *                            archived tasks lose the reference)
 */
import { NextRequest, NextResponse } from "next/server";
import { updateEpic, deleteEpic } from "@/lib/data";
import { auth } from "@/auth";
import { requireAdmin } from "@/lib/auth-helpers";
import { errorResponse, invalid } from "@/lib/api";
import { parseEpicPatch } from "@/lib/validation";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const parsed = parseEpicPatch(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);

    const epic = await updateEpic(id, parsed.value);
    return NextResponse.json(epic);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const guard = await requireAdmin();
    if ("response" in guard) return guard.response;

    const { id } = await params;
    const result = await deleteEpic(id);
    if (!result.ok && result.reason === "not-found") {
      return NextResponse.json({ error: "Epic not found" }, { status: 404 });
    }
    if (!result.ok) {
      return NextResponse.json(
        { error: `Epic still has ${result.openTasks} task(s). Please reassign them first.` },
        { status: 409 }
      );
    }
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
