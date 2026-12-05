/**
 * GET /api/tasks/[id]/activity → Activity log of a task (oldest first, latest 500 events)
 */
import { NextRequest, NextResponse } from "next/server";
import { getTaskEvents } from "@/lib/data";
import { auth } from "@/auth";
import { errorResponse } from "@/lib/api";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    return NextResponse.json(await getTaskEvents(id));
  } catch (err) {
    return errorResponse(err);
  }
}
