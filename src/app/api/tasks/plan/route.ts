/**
 * POST /api/tasks/plan  → Move several tasks into a sprint (or out of it) at once
 *
 * Body: { ids: string[], sprint: string | null }
 * All-or-nothing: unknown/archived tasks → 404, unknown sprint → 400,
 * closed sprint → 409. Response: { tasks: Task[], changed: number }.
 */
import { NextRequest, NextResponse } from "next/server";
import { planTasks } from "@/lib/data";
import { auth } from "@/auth";
import { errorResponse, invalid } from "@/lib/api";
import { parseBulkPlan } from "@/lib/bulk-plan";

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = parseBulkPlan(await req.json());
    if (!parsed.ok) return invalid(parsed.errors);

    const { ids, sprint } = parsed.value;
    const result = await planTasks(ids, sprint, session.user?.name ?? null);
    if (!result.ok) {
      switch (result.reason) {
        case "sprint-not-found":
          return NextResponse.json({ error: "Sprint does not exist" }, { status: 400 });
        case "tasks-not-found":
          return NextResponse.json({ error: "Some tasks do not exist or are archived", ids: result.ids }, { status: 404 });
        case "blocked":
          return NextResponse.json({ error: result.message }, { status: 409 });
      }
    }
    return NextResponse.json({ tasks: result.tasks, changed: result.changed });
  } catch (err) {
    return errorResponse(err);
  }
}
