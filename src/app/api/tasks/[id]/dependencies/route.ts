/**
 * GET    /api/tasks/[id]/dependencies                → { blockedBy, blocks, blocked }
 * POST   /api/tasks/[id]/dependencies  { blocker }   → add "blocked by <blocker>" (201, new view)
 * DELETE /api/tasks/[id]/dependencies?blocker=<id>   → remove it (200, new view)
 * Any member may change dependencies (same as editing a task).
 * See src/lib/dependencies.ts for the rules (no self-links, duplicates, cycles).
 */
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { addDependency, getDependencies, removeDependency, type DependencyChangeResult } from "@/lib/data";
import { errorResponse, invalid } from "@/lib/api";
import { DEPENDENCY_PROBLEM_TEXT, parseBlockerId } from "@/lib/dependencies";

type Ctx = { params: Promise<{ id: string }> };

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const notFound     = () => NextResponse.json({ error: "Not found" }, { status: 404 });

function changeResponse(res: DependencyChangeResult, okStatus: number) {
  if (res.ok) return NextResponse.json(res.view, { status: okStatus });
  switch (res.reason) {
    case "not-found":         return notFound();
    case "blocker-not-found": return NextResponse.json({ error: "Blocking task not found" }, { status: 400 });
    case "duplicate":         return NextResponse.json({ error: DEPENDENCY_PROBLEM_TEXT.duplicate }, { status: 409 });
    default:                  return NextResponse.json({ error: DEPENDENCY_PROBLEM_TEXT[res.reason] }, { status: 400 });
  }
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    const session = await auth();
    if (!session) return unauthorized();
    const { id } = await params;
    const view = await getDependencies(id);
    return view ? NextResponse.json(view) : notFound();
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const session = await auth();
    if (!session) return unauthorized();
    const parsed = parseBlockerId(await req.json().catch(() => null));
    if (!parsed.ok) return invalid(parsed.errors);
    const { id } = await params;
    return changeResponse(await addDependency(id, parsed.value, session.user?.name ?? null), 201);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    const session = await auth();
    if (!session) return unauthorized();
    const parsed = parseBlockerId({ blocker: req.nextUrl.searchParams.get("blocker") });
    if (!parsed.ok) return invalid(parsed.errors);
    const { id } = await params;
    return changeResponse(await removeDependency(id, parsed.value, session.user?.name ?? null), 200);
  } catch (err) {
    return errorResponse(err);
  }
}
