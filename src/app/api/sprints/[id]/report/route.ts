/**
 * GET /api/sprints/[id]/report → Snapshot stored when the sprint was closed (404 if none)
 */
import { NextRequest, NextResponse } from "next/server";
import { getSprintReport } from "@/lib/data";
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
    const report = await getSprintReport(id);
    if (!report) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json(report);
  } catch (err) {
    return errorResponse(err);
  }
}
