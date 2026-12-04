/**
 * GET  /api/sprints   → All sprints
 * POST /api/sprints   → Create new sprint
 */
import { NextRequest, NextResponse } from "next/server";
import { getSprints, createSprint } from "@/lib/data";
import { auth } from "@/auth";
import { errorResponse, invalid } from "@/lib/api";
import { parseSprintCreate } from "@/lib/validation";

export async function GET() {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const sprints = await getSprints();
    return NextResponse.json(sprints);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseSprintCreate(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);

    const sprint = await createSprint({
      ...parsed.value,
      createdBy: session.user?.name ?? undefined,
    });
    return NextResponse.json(sprint, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
