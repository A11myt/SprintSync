/**
 * GET  /api/epics   → All epics
 * POST /api/epics   → Create new epic
 */
import { NextRequest, NextResponse } from "next/server";
import { getEpics, createEpic } from "@/lib/data";
import { auth } from "@/auth";
import { errorResponse, invalid } from "@/lib/api";
import { parseEpicCreate } from "@/lib/validation";

export async function GET() {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const epics = await getEpics();
    return NextResponse.json(epics);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseEpicCreate(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);

    const epic = await createEpic(parsed.value);
    return NextResponse.json(epic, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
