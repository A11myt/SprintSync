/**
 * POST /api/tasks/[id]/checklist → Edit one checklist item of the task body
 * Body: { op: "toggle", index, text, checked } | { op: "add", text }
 *     | { op: "remove", index, text } | { op: "rename", index, text, newText }
 * `text` is the item's current text as a guard; if the body changed
 * meanwhile, the answer is 409 and nothing is written. Any member may do this
 * (same as editing the description).
 */
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { editChecklist } from "@/lib/data";
import { errorResponse, invalid } from "@/lib/api";
import { parseChecklistOp } from "@/lib/checklist";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseChecklistOp(await req.json().catch(() => null));
    if (!parsed.ok) return invalid(parsed.errors);

    const { id } = await params;
    const res = await editChecklist(id, parsed.value, session.user?.name ?? null);
    if (!res.ok) {
      return res.reason === "not-found"
        ? NextResponse.json({ error: "Not found" }, { status: 404 })
        : NextResponse.json({ error: "The checklist was changed meanwhile – reload and try again." }, { status: 409 });
    }
    return NextResponse.json(res.task);
  } catch (err) {
    return errorResponse(err);
  }
}
