/**
 * PATCH  /api/epics/[id]  → Update epic
 * DELETE /api/epics/[id]  → Delete epic (409 if tasks assigned)
 */
import { NextRequest, NextResponse } from "next/server";
import { updateEpic, deleteEpic, getTasks } from "@/lib/data";
import { auth } from "@/auth";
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
    const session = await auth();
    if (session?.user.role !== "admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const { id } = await params;
    const tasks = (await getTasks()).filter(t => t.epic === id);
    if (tasks.length > 0) {
      return NextResponse.json(
        { error: `Epic still has ${tasks.length} task(s). Please reassign them first.` },
        { status: 409 }
      );
    }
    await deleteEpic(id);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return errorResponse(err);
  }
}
